"""用户哈希工具。

设计要点
-------
- 为用户ID生成稳定哈希，用于用户隐私保护
- 支持 MD5 / SHA1 / SHA256 三种算法
- 同一用户ID 始终生成相同哈希（无盐值）
- 用于在不存储原始用户ID的场景下做去重与统计

参考来源：通用哈希算法（公开标准，无版权风险）
信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import hashlib
from typing import Literal


HashAlgorithm = Literal["md5", "sha1", "sha256"]


def hash_user_id(
    user_id: str,
    algorithm: HashAlgorithm = "md5",
    prefix: str = "",
) -> str:
    """为用户ID生成稳定哈希。

    Args:
        user_id: 原始用户ID
        algorithm: 哈希算法，默认 md5（性能最佳）
        prefix: 可选前缀，便于区分不同平台用户（如 "xhs_" / "dy_"）

    Returns:
        哈希字符串（16进制小写）

    Examples:
        >>> hash_user_id("123456")
        'e10adc3949ba59abbe56e057f20f883e'
        >>> hash_user_id("123456", prefix="xhs_")
        'xhs_e10adc3949ba59abbe56e057f20f883e'
    """
    if not user_id:
        return ""

    user_id_bytes = str(user_id).encode("utf-8")

    if algorithm == "md5":
        digest = hashlib.md5(user_id_bytes).hexdigest()
    elif algorithm == "sha1":
        digest = hashlib.sha1(user_id_bytes).hexdigest()
    elif algorithm == "sha256":
        digest = hashlib.sha256(user_id_bytes).hexdigest()
    else:
        raise ValueError(f"未知哈希算法: {algorithm}")

    return f"{prefix}{digest}" if prefix else digest


def hash_with_salt(
    user_id: str,
    salt: str,
    algorithm: HashAlgorithm = "sha256",
) -> str:
    """带盐值的哈希（用于不可逆存储）。

    Args:
        user_id: 原始用户ID
        salt: 盐值（推荐使用 UUID 或随机字符串）
        algorithm: 哈希算法，默认 sha256

    Returns:
        哈希字符串（16进制小写）
    """
    if not user_id or not salt:
        return ""

    salted = f"{salt}:{user_id}".encode("utf-8")

    if algorithm == "md5":
        return hashlib.md5(salted).hexdigest()
    if algorithm == "sha1":
        return hashlib.sha1(salted).hexdigest()
    if algorithm == "sha256":
        return hashlib.sha256(salted).hexdigest()
    raise ValueError(f"未知哈希算法: {algorithm}")


def anonymize_user_id(
    user_id: str,
    keep_prefix: int = 2,
    keep_suffix: int = 2,
) -> str:
    """用户ID脱敏（保留首尾字符，中间用 * 替换）。

    Args:
        user_id: 原始用户ID
        keep_prefix: 保留前缀字符数
        keep_suffix: 保留后缀字符数

    Returns:
        脱敏后的字符串

    Examples:
        >>> anonymize_user_id("user123456")
        'us******56'
    """
    if not user_id:
        return ""
    if len(user_id) <= keep_prefix + keep_suffix:
        return "*" * len(user_id)

    masked_len = len(user_id) - keep_prefix - keep_suffix
    return user_id[:keep_prefix] + "*" * masked_len + user_id[-keep_suffix:]


__all__ = [
    "hash_user_id",
    "hash_with_salt",
    "anonymize_user_id",
    "HashAlgorithm",
]
