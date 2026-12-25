"""极速 HTTP 代理 Provider。

设计要点
-------
- 通过极速 HTTP API 拉取代理 IP
- API 文档参考：jshk.com.cn（需要用户提供 API Key）
- IP 默认有效期 1-5 分钟，按 API 返回的 expire 字段解析
- 使用 httpx.AsyncClient 异步请求 API
- 敏感信息（API_KEY、ORDER_ID）从环境变量读取

环境变量
-------
- JISHU_HTTP_API_KEY: API Key（必填）
- JISHU_HTTP_ORDER_ID: 订单号（可选）
- JISHU_HTTP_API_URL: API 地址（可选，默认 https://api.jshk.com.cn）

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import os
import time
from typing import List

import httpx

from ...core.logger import logger
from ..base_proxy import AbstractProxyProvider
from ..types import IpInfo


class JishuHttpProxyProvider(AbstractProxyProvider):
    """极速 HTTP 代理 Provider。

    API 接口示例：
        GET https://api.jshk.com.cn/ip/getip?api_key=xxx&num=5&format=json

    返回示例（参考文档，实际以 API 返回为准）：
        {
            "code": 0,
            "data": [
                {"ip": "1.2.3.4", "port": 8080, "expire_at": 1700000000}
            ]
        }
    """

    provider_name = "jishu_http"

    def __init__(self) -> None:
        # FIX-2026-07-28: 环境变量名统一加 COOKIE_AUTO_ 前缀，与主项目 .env 对齐
        self._api_key = os.getenv("COOKIE_AUTO_JISHU_HTTP_API_KEY", "")
        self._order_id = os.getenv("COOKIE_AUTO_JISHU_HTTP_ORDER_ID", "")
        self._api_url = os.getenv(
            "COOKIE_AUTO_JISHU_HTTP_API_URL", "https://api.jshk.com.cn"
        ).rstrip("/")
        self._client: httpx.AsyncClient | None = None

        if not self._api_key:
            logger.warning(
                "JISHU_HTTP_API_KEY 未设置，极速 HTTP Provider 将无法工作"
            )

    async def _get_client(self) -> httpx.AsyncClient:
        """懒加载 httpx.AsyncClient。"""
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=10.0)
        return self._client

    async def fetch(self, count: int = 1) -> List[IpInfo]:
        """从极速 HTTP 拉取代理 IP。

        Args:
            count: 需要的 IP 数量

        Returns:
            IpInfo 列表，失败返回空列表
        """
        if not self._api_key:
            logger.error("JISHU_HTTP_API_KEY 未配置，无法拉取代理 IP")
            return []

        client = await self._get_client()
        params = {
            "api_key": self._api_key,
            "num": str(count),
            "format": "json",
        }
        if self._order_id:
            params["order_id"] = self._order_id

        try:
            response = await client.get(
                f"{self._api_url}/ip/getip", params=params
            )
            response.raise_for_status()
            data = response.json()

            if data.get("code") != 0:
                logger.error(f"极速 HTTP API 返回错误: {data}")
                return []

            ip_list: List[IpInfo] = []
            for item in data.get("data", []):
                ip_list.append(
                    IpInfo(
                        ip=str(item["ip"]),
                        port=int(item["port"]),
                        expire_at=int(item.get("expire_at", 0)),
                        region=item.get("region", ""),
                        source=self.provider_name,
                    )
                )
            logger.info(f"极速 HTTP 拉取 {len(ip_list)} 个代理 IP")
            return ip_list
        except Exception as e:
            logger.error(f"极速 HTTP 拉取异常: {e}")
            return []

    async def release(self, ip_info: IpInfo) -> None:
        """极速 HTTP 通常按时间过期，无需主动释放。"""
        pass

    async def close(self) -> None:
        """关闭 httpx 客户端。"""
        if self._client and not self._client.is_closed:
            await self._client.aclose()
