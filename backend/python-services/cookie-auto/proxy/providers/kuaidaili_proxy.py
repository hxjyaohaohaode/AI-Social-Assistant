"""快代理 Provider。

设计要点
-------
- 通过快代理 API 拉取代理 IP
- API 文档参考：kuaidaili.com（需要用户提供 API Key / 订单号）
- 支持 OpenSSL / 隧道两种模式，本实现使用 OpenSSL（按需拉取）
- 使用 httpx.AsyncClient 异步请求 API
- 敏感信息从环境变量读取

环境变量（统一使用 COOKIE_AUTO_ 前缀，与主项目 .env 对齐）
-------
- COOKIE_AUTO_KUAILIDAILI_API_KEY: API Key（必填，对应 .env 中的同名变量）
- COOKIE_AUTO_KUAILIDAILI_ORDER_ID: 订单号（可选，快代理 OpenAPI 需要）
- COOKIE_AUTO_KUAILIDAILI_API_URL: API 地址（可选，默认 https://dps.kdlapi.com）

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


class KuaidailiProxyProvider(AbstractProxyProvider):
    """快代理 Provider。

    API 接口示例：
        GET https://dps.kdlapi.com/api/getdps/?orderid=xxx&num=5&format=json

    返回示例（参考文档，实际以 API 返回为准）：
        {
            "code": 0,
            "data": {
                "proxy_list": ["1.2.3.4:8080", "5.6.7.8:8888"],
                "expire_at": 1700000000
            }
        }
    """

    provider_name = "kuaidaili"

    def __init__(self) -> None:
        # FIX-2026-07-28: 环境变量名统一加 COOKIE_AUTO_ 前缀，与主项目 .env 和前端面板对齐
        self._api_key = os.getenv("COOKIE_AUTO_KUAILIDAILI_API_KEY", "")
        self._order_id = os.getenv("COOKIE_AUTO_KUAILIDAILI_ORDER_ID", "")
        self._api_url = os.getenv(
            "COOKIE_AUTO_KUAILIDAILI_API_URL", "https://dps.kdlapi.com"
        ).rstrip("/")
        self._client: httpx.AsyncClient | None = None

        if not self._order_id:
            logger.warning(
                "KUAIDAILI_ORDER_ID 未设置，快代理 Provider 将无法工作"
            )

    async def _get_client(self) -> httpx.AsyncClient:
        """懒加载 httpx.AsyncClient。"""
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=10.0)
        return self._client

    async def fetch(self, count: int = 1) -> List[IpInfo]:
        """从快代理拉取代理 IP。

        Args:
            count: 需要的 IP 数量

        Returns:
            IpInfo 列表，失败返回空列表
        """
        if not self._order_id:
            logger.error("KUAIDAILI_ORDER_ID 未配置，无法拉取代理 IP")
            return []

        client = await self._get_client()
        params = {
            "orderid": self._order_id,
            "num": str(count),
            "format": "json",
            "pt": "1",  # 协议类型：1=HTTP
        }
        if self._api_key:
            params["signature"] = self._api_key

        try:
            response = await client.get(
                f"{self._api_url}/api/getdps/", params=params
            )
            response.raise_for_status()
            data = response.json()

            if data.get("code") != 0:
                logger.error(f"快代理 API 返回错误: {data}")
                return []

            inner = data.get("data", {})
            proxy_list = inner.get("proxy_list", [])
            expire_at = int(inner.get("expire_at", 0))

            ip_list: List[IpInfo] = []
            for proxy_str in proxy_list:
                # 格式：ip:port
                if ":" not in proxy_str:
                    continue
                ip, port_str = proxy_str.rsplit(":", 1)
                ip_list.append(
                    IpInfo(
                        ip=ip.strip(),
                        port=int(port_str.strip()),
                        expire_at=expire_at,
                        source=self.provider_name,
                    )
                )
            logger.info(f"快代理拉取 {len(ip_list)} 个代理 IP")
            return ip_list
        except Exception as e:
            logger.error(f"快代理拉取异常: {e}")
            return []

    async def release(self, ip_info: IpInfo) -> None:
        """快代理按时间过期，无需主动释放。"""
        pass

    async def close(self) -> None:
        """关闭 httpx 客户端。"""
        if self._client and not self._client.is_closed:
            await self._client.aclose()
