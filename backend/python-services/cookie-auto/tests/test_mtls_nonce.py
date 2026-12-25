"""A4：Webhook nonce 重放去重测试（Redis SETNX TTL，重复 nonce 直接拒绝）。"""

from __future__ import annotations

import sys
import time
import types
from pathlib import Path
from types import SimpleNamespace

import pytest

# 与 tests/test_workers_contract.py 相同的命名空间包注册模式
_ROOT = Path(__file__).resolve().parent.parent
if "cookie_auto" not in sys.modules:
    _pkg = types.ModuleType("cookie_auto")
    _pkg.__path__ = [str(_ROOT)]  # type: ignore[attr-defined]
    sys.modules["cookie_auto"] = _pkg

from cookie_auto.core import redis_client as rc  # noqa: E402
from cookie_auto.core.mtls import (  # noqa: E402
    sign_webhook_payload,
    verify_webhook_signature,
)

SECRET = "unit-test-webhook-secret-0123456789abcdef"  # ≥32 字节


class FakeNonceRedis:
    """SET NX EX 最小语义。"""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}

    async def set(self, key: str, value: str, nx: bool = False, ex: int | None = None):
        if nx and key in self.store:
            return None
        self.store[key] = value
        return True


@pytest.fixture()
def nonce_env(monkeypatch):
    monkeypatch.setattr(
        sys.modules["cookie_auto.core.mtls"],
        "STATIC_CONFIG",
        SimpleNamespace(webhook_hmac_secret=SECRET),
        raising=True,
    )
    fake = FakeNonceRedis()

    async def _get_redis():
        return fake

    monkeypatch.setattr(rc, "get_redis", _get_redis)
    return fake


def _signed_headers(payload: dict) -> dict[str, str]:
    return sign_webhook_payload(payload, secret=SECRET)


@pytest.mark.asyncio
async def test_valid_signature_passes(nonce_env) -> None:
    payload = {"type": "ai-content-ready", "data": {"ok": True}}
    assert await verify_webhook_signature(payload, _signed_headers(payload)) is True


@pytest.mark.asyncio
async def test_duplicate_nonce_rejected(nonce_env) -> None:
    """A4 核心：同一 nonce 第二次出现必须被拒（防重放）。"""
    payload = {"type": "ai-content-ready", "data": {"n": 1}}
    headers = _signed_headers(payload)

    assert await verify_webhook_signature(payload, dict(headers)) is True
    assert await verify_webhook_signature(payload, dict(headers)) is False


@pytest.mark.asyncio
async def test_expired_timestamp_rejected(nonce_env) -> None:
    payload = {"type": "x"}
    headers = _signed_headers(payload)
    stale_ts = str(int(time.time()) - 10_000)
    nonce = headers["X-Webhook-Nonce"]
    bad_sig = headers["X-Webhook-Signature"].replace("a", "b")  # 签名随消息失效
    tampered = {
        "X-Webhook-Timestamp": stale_ts,
        "X-Webhook-Nonce": nonce,
        "X-Webhook-Signature": bad_sig,
    }
    assert await verify_webhook_signature(payload, tampered) is False


@pytest.mark.asyncio
async def test_bad_signature_rejected(nonce_env) -> None:
    payload = {"type": "x"}
    headers = _signed_headers(payload)
    headers["X-Webhook-Signature"] = "0" * 64
    assert await verify_webhook_signature(payload, headers) is False


@pytest.mark.asyncio
async def test_missing_headers_rejected(nonce_env) -> None:
    assert await verify_webhook_signature({"type": "x"}, {}) is False


@pytest.mark.asyncio
async def test_redis_failure_fails_closed(nonce_env, monkeypatch) -> None:
    """nonce 去重的 Redis 异常 → fail-closed 拒绝（不放行潜在重放）。"""

    async def _broken():
        raise ConnectionError("redis down")

    monkeypatch.setattr(rc, "get_redis", _broken)
    payload = {"type": "x"}
    assert await verify_webhook_signature(payload, _signed_headers(payload)) is False
