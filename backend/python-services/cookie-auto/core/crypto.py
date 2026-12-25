"""Cookie 凭据静态加密模块（A3：AES-256-GCM）。

设计要点：
- 算法：AES-256-GCM（cryptography 库 AEAD，自带完整性校验）
- 密钥：环境变量 COOKIE_ENCRYPTION_KEY（base64 编码，解码后 >=32 字节）
- nonce：每次加密随机生成 12 字节（GCM 标准长度，绝不复用）
- 密文格式："enc:v1:" + base64(nonce + ciphertext + tag)，版本化前缀便于算法轮换
- production 下密钥缺失 → RuntimeError 拒绝启动（fail-closed）
- 开发环境缺失 → 每次进程启动生成临时随机密钥并 WARN
  （跨重启后历史密文不可读属预期行为）
- 解密遇到无前缀内容视为历史明文，由调用方走"原样返回+写回自愈迁移"路径
- 严禁把明文 cookie 写入日志

信息时效: 截至 2026-08-22
"""

from __future__ import annotations

import base64
import os
from typing import Optional

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .logger import logger

# 密文前缀（v1 = AES-256-GCM）
CIPHERTEXT_PREFIX = "enc:v1:"

# GCM 标准 nonce 长度（12 字节）
_NONCE_BYTES = 12

# AES-256 密钥长度（字节）
KEY_LENGTH = 32

# 密钥环境变量名
KEY_ENV_NAME = "COOKIE_ENCRYPTION_KEY"

# 进程内缓存的主密钥（懒加载，进程生命周期内不变）
_master_key: Optional[bytes] = None


def _static_env() -> str:
    """与 StaticConfig.environment / logger 同源的环境判定。

    NOTE: 此处直读环境变量而非导入 STATIC_CONFIG —— 与 core/logger.py 相同理由，
    保持模块加载顺序无关性，避免 config<->crypto 潜在初始化环。
    """
    return os.getenv("PYTHON_ENV", os.getenv("NODE_ENV", "development"))


def _generate_dev_key_hint() -> str:
    """返回密钥生成方法提示（用于错误信息）。"""
    return (
        f'生成方法: python -c "import os,base64; '
        f"print(base64.b64encode(os.urandom({KEY_LENGTH})).decode())\""
    )


def load_master_key(force_reload: bool = False) -> bytes:
    """加载主密钥（进程内缓存）。

    规则：
        - COOKIE_ENCRYPTION_KEY 已配置且合法 → 直接使用（解码后取前 32 字节）
        - 未配置且 environment=production → RuntimeError 拒绝启动（fail-closed）
        - 未配置且非 production → 每次进程启动生成临时随机密钥并 WARN

    Args:
        force_reload: 强制重新读取环境变量（测试用）

    Returns:
        32 字节 AES-256 主密钥
    """
    global _master_key
    if _master_key is not None and not force_reload:
        return _master_key

    env_value = os.getenv(KEY_ENV_NAME, "").strip()
    if env_value:
        try:
            decoded = base64.b64decode(env_value, validate=True)
        except Exception as exc:
            raise RuntimeError(
                f"{KEY_ENV_NAME} 不是合法的 base64 编码（{exc}）。{_generate_dev_key_hint()}"
            ) from exc
        if len(decoded) < KEY_LENGTH:
            raise RuntimeError(
                f"{KEY_ENV_NAME} 解码后不足 {KEY_LENGTH} 字节（当前 {len(decoded)} 字节），"
                f"AES-256 需要至少 {KEY_LENGTH} 字节。{_generate_dev_key_hint()}"
            )
        _master_key = decoded[:KEY_LENGTH]
        return _master_key

    # 密钥未配置
    if _static_env() == "production":
        raise RuntimeError(
            f"production 环境必须配置 {KEY_ENV_NAME}（base64 编码的 {KEY_LENGTH} 字节密钥），"
            f"拒绝以明文存储 Cookie 凭据启动。{_generate_dev_key_hint()}"
        )

    # 开发环境：临时随机密钥（跨重启不可读属预期）
    _master_key = os.urandom(KEY_LENGTH)
    logger.warning(
        f"{KEY_ENV_NAME} 未配置，已生成本次进程临时随机密钥；"
        f"重启后历史加密 Cookie 将不可读（开发环境预期行为）。生产部署请务必配置该变量。"
    )
    return _master_key


def reset_crypto_state() -> None:
    """重置进程内密钥缓存（仅供测试使用）。"""
    global _master_key
    _master_key = None


def is_encrypted(text: str) -> bool:
    """判断文本是否为本模块加密格式（带 enc:v1: 前缀）。"""
    return isinstance(text, str) and text.startswith(CIPHERTEXT_PREFIX)


def encrypt_text(plaintext: str) -> str:
    """加密文本（AES-256-GCM，随机 12 字节 nonce）。

    Args:
        plaintext: 明文（如 cookie_json）

    Returns:
        "enc:v1:" + base64(nonce + ciphertext + tag)
    """
    if not isinstance(plaintext, str):
        raise TypeError("encrypt_text 仅接受 str 输入")
    key = load_master_key()
    nonce = os.urandom(_NONCE_BYTES)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext.encode("utf-8"), None)
    return CIPHERTEXT_PREFIX + base64.b64encode(nonce + ciphertext).decode("ascii")


def decrypt_text(token: str) -> str:
    """解密文本。

    Args:
        token: encrypt_text 的输出（或任意无前缀字符串）

    Returns:
        解密后的明文

    Raises:
        ValueError: 无 enc:v1: 前缀（调用方可按历史明文处理实现自愈迁移）
        ValueError: 前缀存在但解密失败（密钥不匹配/数据损坏/被篡改）
    """
    if not is_encrypted(token):
        raise ValueError("内容不含加密前缀，视为历史明文")
    try:
        raw = base64.b64decode(token[len(CIPHERTEXT_PREFIX):], validate=True)
    except Exception as exc:
        raise ValueError(f"密文 base64 解码失败: {exc}") from exc

    if len(raw) < _NONCE_BYTES + 16:  # nonce + GCM tag 最短长度
        raise ValueError("密文长度非法")

    nonce, ciphertext = raw[:_NONCE_BYTES], raw[_NONCE_BYTES:]
    key = load_master_key()
    try:
        return AESGCM(key).decrypt(nonce, ciphertext, None).decode("utf-8")
    except InvalidTag as exc:
        raise ValueError("解密失败：密钥不匹配或数据已被篡改") from exc


def decrypt_cookie_json_or_passthrough(stored_value: Optional[str]) -> tuple[str, bool]:
    """读取 cookies.cookie_json 的统一入口（含明文自愈迁移语义）。

    - 带 enc:v1: 前缀 → 解密返回 (明文, True)
    - 无前缀（历史明文）→ 原样返回 (原文, False)，调用方下次写回时应重新加密
    - None → ("", False)

    Returns:
        (cookie_json 明文, 是否原本为密文)
    """
    if not stored_value:
        return "", False
    if not is_encrypted(stored_value):
        # 历史明文：原样返回，由调用方在下次写回时自动加密迁移
        return stored_value, False
    return decrypt_text(stored_value), True


def encrypt_cookie_json_for_storage(cookie_json: str) -> str:
    """写入 cookies.cookie_json 的统一入口（强制加密）。

    已是密文的内容不重复加密（幂等），避免双重包裹。
    """
    if is_encrypted(cookie_json):
        return cookie_json
    return encrypt_text(cookie_json)


__all__ = [
    "CIPHERTEXT_PREFIX",
    "KEY_ENV_NAME",
    "KEY_LENGTH",
    "load_master_key",
    "reset_crypto_state",
    "is_encrypted",
    "encrypt_text",
    "decrypt_text",
    "decrypt_cookie_json_or_passthrough",
    "encrypt_cookie_json_for_storage",
]
