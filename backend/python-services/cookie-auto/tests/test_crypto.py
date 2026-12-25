"""core/crypto.py 安全测试（A3 / F1）。

覆盖点：
  1. AES-256-GCM 加解密往返 + 密文格式（enc:v1: 前缀 + 随机 nonce）
  2. 篡改/密钥不匹配 → 解密失败
  3. production 缺密钥 fail-closed；开发环境临时密钥
  4. 历史明文自愈迁移语义（passthrough + 幂等加密）

信息时效：截至 2026-08-22
"""

from __future__ import annotations

import base64
import os

import pytest

from cookie_auto.core import crypto


@pytest.fixture(autouse=True)
def _reset_key_state(monkeypatch):
    """每个用例独立：重置进程内密钥缓存并隔离环境变量。"""
    monkeypatch.setenv("PYTHON_ENV", "development")
    crypto.reset_crypto_state()
    yield
    crypto.reset_crypto_state()


def _set_valid_key(monkeypatch) -> None:
    monkeypatch.setenv(
        "COOKIE_ENCRYPTION_KEY",
        base64.b64encode(bytes(range(32))).decode("ascii"),
    )


def test_encrypt_decrypt_roundtrip(monkeypatch) -> None:
    _set_valid_key(monkeypatch)
    plaintext = '{"cookies": [{"name": "sessionid", "value": "abc"}]}'
    token = crypto.encrypt_text(plaintext)

    assert token.startswith(crypto.CIPHERTEXT_PREFIX)
    assert plaintext not in token  # 明文绝不直接出现在密文中
    assert crypto.decrypt_text(token) == plaintext


def test_nonce_is_random_each_time(monkeypatch) -> None:
    _set_valid_key(monkeypatch)
    t1 = crypto.encrypt_text("same-input")
    t2 = crypto.encrypt_text("same-input")
    assert t1 != t2  # nonce 每次随机，相同明文产生不同密文


def test_tampered_ciphertext_rejected(monkeypatch) -> None:
    _set_valid_key(monkeypatch)
    token = crypto.encrypt_text("sensitive")
    raw = bytearray(base64.b64decode(token[len(crypto.CIPHERTEXT_PREFIX):]))
    raw[-1] ^= 0xFF  # 翻转最后一个字节（tag 区域）
    tampered = crypto.CIPHERTEXT_PREFIX + base64.b64encode(bytes(raw)).decode()
    with pytest.raises(ValueError, match="解密失败"):
        crypto.decrypt_text(tampered)


def test_wrong_key_rejected(monkeypatch) -> None:
    _set_valid_key(monkeypatch)
    token = crypto.encrypt_text("sensitive")
    crypto.reset_crypto_state()
    monkeypatch.setenv(
        "COOKIE_ENCRYPTION_KEY", base64.b64encode(b"x" * 32).decode("ascii")
    )
    crypto.reset_crypto_state()
    with pytest.raises(ValueError):
        crypto.decrypt_text(token)


def test_plaintext_passthrough_semantics() -> None:
    """无前缀内容视为历史明文：原样返回且标记非密文（自愈迁移依据）。"""
    legacy = '[{"name": "k", "value": "v"}]'
    plain, was_cipher = crypto.decrypt_cookie_json_or_passthrough(legacy)
    assert plain == legacy
    assert was_cipher is False


def test_self_heal_migration_helpers(monkeypatch) -> None:
    """历史明文 → encrypt 幂等包裹 → 读回一致。"""
    _set_valid_key(monkeypatch)
    legacy = '[{"name": "k", "value": "v"}]'

    stored = crypto.encrypt_cookie_json_for_storage(legacy)
    assert crypto.is_encrypted(stored)

    # 已是密文再次写回不重复包裹（幂等）
    assert crypto.encrypt_cookie_json_for_storage(stored) == stored

    plain, was_cipher = crypto.decrypt_cookie_json_or_passthrough(stored)
    assert plain == legacy
    assert was_cipher is True


def test_production_missing_key_fails_closed(monkeypatch) -> None:
    monkeypatch.setenv("PYTHON_ENV", "production")
    monkeypatch.delenv("COOKIE_ENCRYPTION_KEY", raising=False)
    crypto.reset_crypto_state()
    with pytest.raises(RuntimeError, match="COOKIE_ENCRYPTION_KEY"):
        crypto.load_master_key()


def test_short_key_rejected(monkeypatch) -> None:
    monkeypatch.setenv(
        "COOKIE_ENCRYPTION_KEY", base64.b64encode(b"tooshort").decode("ascii")
    )
    crypto.reset_crypto_state()
    with pytest.raises(RuntimeError, match="不足 32 字节|至少 32"):
        crypto.load_master_key()


def test_invalid_base64_key_rejected(monkeypatch) -> None:
    monkeypatch.setenv("COOKIE_ENCRYPTION_KEY", "@@@not-base64@@@")
    crypto.reset_crypto_state()
    with pytest.raises(RuntimeError, match="base64"):
        crypto.load_master_key()


def test_dev_missing_key_generates_ephemeral(monkeypatch) -> None:
    monkeypatch.delenv("COOKIE_ENCRYPTION_KEY", raising=False)
    crypto.reset_crypto_state()
    key = crypto.load_master_key()
    assert len(key) == 32
    # 进程内缓存复用同一把临时密钥
    assert crypto.load_master_key() is key
