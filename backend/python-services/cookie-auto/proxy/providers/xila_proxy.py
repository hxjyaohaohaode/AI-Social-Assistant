"""夕拉代理 Provider。

设计要点
-------
- 通过夕拉 API 拉取代理 IP
- API 文档参考：xiladaili.com（需要用户提供 API Key）
- IP 默认有效期 1-5 分钟
- 使用 httpx.AsyncClient 异步请求 API
- 敏感信息从环境变量读取

环境变量
-------
- XILA_API_KEY: API Key（必填）
- XILA_API_URL: API 地址（可选，默认 https://api.xiladaili.com）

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


class XilaProxyProvider(AbstractProxyProvider):
    """夕拉代理 Provider。

    API 接口示例：
        GET https://api.xiladaili.com/IpManager/getIp?api_key=xxx&num=5&type=1

    返回示例（参考文档，实际以 API 返回为准）：
        {
            "code": 200,
            "data": [
                {"ip": "1.2.3.4", "port": 8080, "expire": 300}
            ]
        }
    """

    provider_name = "xila"

    def __init__(self) -> None:
        # FIX-2026-07-28: 环境变量名统一加 COOKIE_AUTO_ 前缀，与主项目 .env 对齐
        self._api_key = os.getenv("COOKIE_AUTO_XILA_API_KEY", "")
        self._api_url = os.getenv(
            "COOKIE_AUTO_XILA_API_URL", "https://api.xiladaili.com"
        ).rstrip("/")
        self._client: httpx.AsyncClient | None = None

        if not self._api_key:
            logger.warning("XILA_API_KEY 未设置，夕拉 Provider 将无法工作")

    async def _get_client(self) -> httpx.AsyncClient:
        """懒加载 httpx.AsyncClient。"""
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=10.0)
        return self._client

    async def fetch(self, count: int = 1) -> List[IpInfo]:
        """从夕拉拉取代理 IP。

        Args:
            count: 需要的 IP 数量

        Returns:
            IpInfo 列表，失败返回空列表
        """
        if not self._api_key:
            logger.error("XILA_API_KEY 未配置，无法拉取代理 IP")
            return []

        client = await self._get_client()
        params = {
            "api_key": self._api_key,
            "num": str(count),
            "type": "1",  # 1=HTTP
            "format": "json",
        }

        try:
            response = await client.get(
                f"{self._api_url}/IpManager/getIp", params=params
            )
            response.raise_for_status()
            data = response.json()

            # 夕拉的 code=200 表示成功（与极速/快代理不同）
            if data.get("code") != 200:
                logger.error(f"夕拉 API 返回错误: {data}")
                return []

            ip_list: List[IpInfo] = []
            now = time.time()
            for item in data.get("data", []):
                # 夕拉的 expire 是剩余秒数，需要转换为时间戳
                expire_seconds = int(item.get("expire", 300))
                ip_list.append(
                    IpInfo(
                        ip=str(item["ip"]),
                        port=int(item["port"]),
                        expire_at=int(now + expire_seconds),
                        region=item.get("region", ""),
                        source=self.provider_name,
                    )
                )
            logger.info(f"夕拉拉取 {len(ip_list)} 个代理 IP")
            return ip_list
        except Exception as e:
            logger.error(f"夕拉拉取异常: {e}")
            return []

    async def release(self, ip_info: IpInfo) -> None:
        """夕拉按时间过期，无需主动释放。"""
        pass

    async def close(self) -> None:
        """关闭 httpx 客户端。"""
        if self._client and not self._client.is_closed:
            await self._client.aclose()
