"""mTLS 双向证书认证客户端。

设计要点：
- 主项目与 Cookie 子系统之间使用 mTLS 双向证书认证（决策确认）
- 主项目调用 Cookie 子系统 API 时携带客户端证书
- Cookie 子系统调用主项目 API 时也携带客户端证书
- 证书路径通过环境变量配置
"""

from __future__ import annotations

from typing import Any

import httpx

from .config import STATIC_CONFIG
from .logger import logger


class MtlsClient:
    """mTLS 双向证书认证 HTTP 客户端。"""

    def __init__(
        self,
        base_url: str,
        cert_path: str | None = None,
        key_path: str | None = None,
        ca_path: str | None = None,
        timeout: float = 30.0,
    ):
        self.base_url = base_url.rstrip("/")
        self._cert_path = cert_path or STATIC_CONFIG.mtls_cert_path
        self._key_path = key_path or STATIC_CONFIG.mtls_key_path
        self._ca_path = ca_path or STATIC_CONFIG.mtls_ca_path
        self._timeout = timeout
        self._client: httpx.AsyncClient | None = None

    async def __aenter__(self) -> "MtlsClient":
        await self._ensure_client()
        return self

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        await self.close()

    async def _ensure_client(self) -> None:
        """确保 httpx 客户端已初始化。"""
        if self._client is None:
            # 检查证书文件是否存在
            import os
            if not os.path.exists(self._cert_path):
                logger.warning(f"mTLS 证书不存在: {self._cert_path}，降级为无证书模式")
                self._client = httpx.AsyncClient(timeout=self._timeout)
            else:
                self._client = httpx.AsyncClient(
                    cert=(self._cert_path, self._key_path),
                    verify=self._ca_path if os.path.exists(self._ca_path) else True,
                    timeout=self._timeout,
                )

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def get(self, path: str, **kwargs: Any) -> httpx.Response:
        await self._ensure_client()
        assert self._client is not None
        return await self._client.get(f"{self.base_url}{path}", **kwargs)

    async def post(self, path: str, **kwargs: Any) -> httpx.Response:
        await self._ensure_client()
        assert self._client is not None
        return await self._client.post(f"{self.base_url}{path}", **kwargs)

    async def put(self, path: str, **kwargs: Any) -> httpx.Response:
        await self._ensure_client()
        assert self._client is not None
        return await self._client.put(f"{self.base_url}{path}", **kwargs)

    async def delete(self, path: str, **kwargs: Any) -> httpx.Response:
        await self._ensure_client()
        assert self._client is not None
        return await self._client.delete(f"{self.base_url}{path}", **kwargs)


async def create_mtls_client(base_url: str | None = None) -> MtlsClient:
    """创建 mTLS 客户端。

    Args:
        base_url: 目标服务 URL，默认为主项目 API

    Returns:
        MtlsClient 实例
    """
    return MtlsClient(base_url or STATIC_CONFIG.main_project_api_url)


# ============================================================================
# Webhook HMAC + 时间戳 + Nonce 签名
# ============================================================================

import hashlib
import hmac
import json
import ssl as _ssl
import time
import uuid

# Webhook 防重放 nonce 去重的 Redis key 前缀（A4）
_NONCE_DEDUP_KEY_PREFIX = "cookie-auto:webhook:nonce:"


def sign_webhook_payload(
    payload: dict[str, Any],
    secret: str | None = None,
    max_age_seconds: int = 300,
) -> dict[str, str]:
    """为 Webhook 负载生成 HMAC + 时间戳 + Nonce 签名。

    签名规则：
        signature = HMAC-SHA256(secret, f"{timestamp}.{nonce}.{payload_json}")

    Args:
        payload: Webhook 负载
        secret: HMAC 密钥（默认从环境变量读取）
        max_age_seconds: 时间戳最大有效期（5 分钟）

    Returns:
        包含签名信息的 headers dict
    """
    secret = secret or STATIC_CONFIG.webhook_hmac_secret
    timestamp = str(int(time.time()))
    nonce = str(uuid.uuid4())
    payload_json = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str)

    message = f"{timestamp}.{nonce}.{payload_json}"
    signature = hmac.new(
        secret.encode("utf-8"),
        message.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    return {
        "X-Webhook-Timestamp": timestamp,
        "X-Webhook-Nonce": nonce,
        "X-Webhook-Signature": signature,
    }


async def verify_webhook_signature(
    payload: dict[str, Any],
    headers: dict[str, str],
    secret: str | None = None,
    max_age_seconds: int = 300,
) -> bool:
    """验证 Webhook 签名（异步：含 nonce 重放去重）。

    Args:
        payload: 接收到的负载
        headers: 接收到的 headers
        secret: HMAC 密钥
        max_age_seconds: 时间戳最大有效期

    Returns:
        True=验证通过，False=验证失败（含重放 nonce / Redis 异常时 fail-closed）
    """
    secret = secret or STATIC_CONFIG.webhook_hmac_secret

    timestamp = headers.get("X-Webhook-Timestamp") or headers.get("x-webhook-timestamp")
    nonce = headers.get("X-Webhook-Nonce") or headers.get("x-webhook-nonce")
    signature = headers.get("X-Webhook-Signature") or headers.get("x-webhook-signature")

    if not all([timestamp, nonce, signature]):
        return False

    # 时间戳有效期校验
    try:
        ts = int(timestamp)
        if abs(int(time.time()) - ts) > max_age_seconds:
            logger.warning(f"Webhook 时间戳过期: {timestamp}")
            return False
    except ValueError:
        return False

    # 重新计算签名并比对
    payload_json = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str)
    message = f"{timestamp}.{nonce}.{payload_json}"
    expected_signature = hmac.new(
        secret.encode("utf-8"),
        message.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(signature, expected_signature):
        logger.warning("Webhook 签名不匹配")
        return False

    # A4：nonce 重放去重 —— SETNX TTL=时间窗，重复 nonce 直接拒绝。
    # 放在签名校验之后，防止攻击者用无效签名消耗合法 nonce。
    if not await _consume_nonce(nonce, max_age_seconds):
        logger.warning(f"Webhook nonce 重放攻击被拦截: nonce={nonce}")
        return False

    return True


async def _consume_nonce(nonce: str, window_seconds: int) -> bool:
    """消费一次 nonce（Redis SETNX + EX）。

    Returns:
        True=首次出现（消费成功）；False=重复 nonce（拒绝）
        Redis 异常时 fail-closed 返回 False（宁可拒收也不放行潜在重放）。
    """
    from .redis_client import get_redis

    try:
        redis = await get_redis()
        acquired = await redis.set(
            f"{_NONCE_DEDUP_KEY_PREFIX}{nonce}",
            "1",
            nx=True,
            ex=max(1, int(window_seconds)),
        )
        return bool(acquired)
    except Exception as exc:
        logger.error(f"nonce 去重检查失败（fail-closed 拒绝）: {exc}")
        return False


# ============================================================================
# 服务端 TLS 启动参数（A4 诚实化：production 强制 mTLS，开发环境纯 HTTP）
# ============================================================================

def build_uvicorn_ssl_args() -> dict[str, Any]:
    """根据环境返回 uvicorn 的 TLS 启动参数。

    - production：MTLS_CERT_PATH / MTLS_KEY_PATH / MTLS_CA_PATH 任一未配置或
      文件不存在 → RuntimeError 拒绝启动（fail-closed）；全部就绪则要求客户端证书
    - 非 production：维持纯 HTTP，启动时打 WARN "mTLS 未启用"

    Returns:
        uvicorn.run(**args) 可直接解包的 kwargs（开发环境为空 dict）

    Raises:
        RuntimeError: production 下 mTLS 配置不完整
    """
    import os as _os

    if STATIC_CONFIG.environment != "production":
        logger.warning("mTLS 未启用：非 production 环境，服务将以纯 HTTP 启动")
        return {}

    cert_path = _os.getenv("MTLS_CERT_PATH", "").strip()
    key_path = _os.getenv("MTLS_KEY_PATH", "").strip()
    ca_path = _os.getenv("MTLS_CA_PATH", "").strip()

    missing = [
        name
        for name, value in (
            ("MTLS_CERT_PATH", cert_path),
            ("MTLS_KEY_PATH", key_path),
            ("MTLS_CA_PATH", ca_path),
        )
        if not value
    ]
    if missing:
        raise RuntimeError(
            "production 环境必须配置 mTLS 三项环境变量: "
            + ", ".join(missing)
            + "。请运行 scripts/gen-mtls-certs.ps1|sh 生成证书后挂载进容器"
        )

    not_found = [
        name
        for name, value in (
            ("MTLS_CERT_PATH", cert_path),
            ("MTLS_KEY_PATH", key_path),
            ("MTLS_CA_PATH", ca_path),
        )
        if not _os.path.isfile(value)
    ]
    if not_found:
        raise RuntimeError(
            "production 环境的 mTLS 证书文件不存在: "
            + ", ".join(f"{name}={path}" for name, path in not_found)
        )

    logger.info("mTLS 已启用（服务端证书 + 客户端证书强制校验）")
    return {
        "ssl_certfile": cert_path,
        "ssl_keyfile": key_path,
        "ssl_ca_certs": ca_path,
        "ssl_cert_reqs": _ssl.CERT_REQUIRED,  # 强制校验客户端证书
    }
