"""HTTP 客户端封装模块。

信息时效: 截至 2026-07-28

设计意图：
- 基于 httpx.AsyncClient 封装统一 HTTP 客户端，支持连接复用与 HTTP/2
- 内置指数退避重试（1s/2s/4s），仅对网络错误与 5xx 重试，避免对 4xx 重试
- 提供模块级单例 get_httpx_client()，避免各处重复创建客户端耗尽连接池
- 客户端懒初始化（首次请求时创建），避免模块导入即触发网络栈初始化
"""

from __future__ import annotations

import asyncio
from typing import Optional

import httpx

from ..core.logger import logger


class HttpxClient:
    """异步 HTTP 客户端，内置重试与超时。

    重试策略：对 httpx.RequestError（网络层错误）与 5xx 响应重试，
    退避间隔 1s/2s/4s（2^attempt），最多 max_retries 次。
    """

    def __init__(
        self,
        timeout: int = 10,
        max_retries: int = 3,
        headers: Optional[dict] = None,
    ) -> None:
        """初始化客户端配置。

        Args:
            timeout: 请求超时秒数，默认 10
            max_retries: 最大重试次数，默认 3
            headers: 默认请求头，会在每次请求中携带
        """
        self._timeout = timeout
        self._max_retries = max_retries
        self._headers = headers or {}
        self._client: Optional[httpx.AsyncClient] = None

    def _ensure_client(self) -> httpx.AsyncClient:
        """懒创建底层 httpx.AsyncClient，避免模块导入即建立连接。"""
        if self._client is None:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(self._timeout),
                headers=self._headers,
                follow_redirects=True,
            )
            logger.debug("HttpxClient 底层 AsyncClient 已创建")
        return self._client

    async def request(self, method: str, url: str, **kwargs: object) -> httpx.Response:
        """通用请求（带重试）。

        设计意图：所有 HTTP 方法最终汇聚于此，统一重试与异常处理，
        避免 get/post 各自实现重试导致逻辑漂移。
        """
        last_exc: Optional[Exception] = None
        for attempt in range(self._max_retries + 1):
            try:
                client = self._ensure_client()
                resp = await client.request(method, url, **kwargs)
                # 仅对 5xx 重试，4xx 视为业务错误立即返回
                if resp.status_code >= 500 and attempt < self._max_retries:
                    logger.warning(
                        f"HTTP {resp.status_code} 触发重试 "
                        f"({attempt + 1}/{self._max_retries}): {url}"
                    )
                    await asyncio.sleep(2 ** attempt)
                    continue
                return resp
            except httpx.RequestError as exc:
                last_exc = exc
                if attempt < self._max_retries:
                    logger.warning(
                        f"请求异常触发重试 ({attempt + 1}/{self._max_retries}): "
                        f"{url} - {exc}"
                    )
                    await asyncio.sleep(2 ** attempt)
                else:
                    logger.error(f"请求最终失败（已重试 {self._max_retries} 次）: {url} - {exc}")
        # 重试耗尽，抛出最后一次异常
        raise last_exc if last_exc else httpx.RequestError("未知请求错误", request=None)

    async def get(self, url: str, params: Optional[dict] = None, **kwargs: object) -> httpx.Response:
        """GET 请求。"""
        return await self.request("GET", url, params=params, **kwargs)

    async def post(
        self,
        url: str,
        json: Optional[dict] = None,
        data: object = None,
        **kwargs: object,
    ) -> httpx.Response:
        """POST 请求。json 与 data 互斥，优先 json。"""
        return await self.request("POST", url, json=json, data=data, **kwargs)

    async def close(self) -> None:
        """关闭底层客户端，释放连接池资源。"""
        if self._client is not None:
            try:
                await self._client.aclose()
                logger.debug("HttpxClient 底层 AsyncClient 已关闭")
            except Exception as exc:
                logger.error(f"HttpxClient 关闭异常: {exc}")
            finally:
                self._client = None


# ----------------------------------------------------------------------------
# 模块级单例：全局共享一个 HttpxClient，避免连接池膨胀
# ----------------------------------------------------------------------------

_global_client: Optional[HttpxClient] = None


def get_httpx_client() -> HttpxClient:
    """获取全局 HttpxClient 单例。

    设计意图：爬虫与上传器频繁发请求，复用单例客户端可复用 TCP 连接、
    减少握手开销。单例在进程生命周期内常驻，由调用方在合适时机 close。
    """
    global _global_client
    if _global_client is None:
        _global_client = HttpxClient()
        logger.info("全局 HttpxClient 单例已创建")
    return _global_client


__all__ = ["HttpxClient", "get_httpx_client"]