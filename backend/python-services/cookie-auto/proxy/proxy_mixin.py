"""代理 Mixin：为 Crawler 注入代理能力。

设计要点
-------
- 通过 Mixin 模式为 BaseCrawler 增加代理池支持
- 提供 get_proxy / release_proxy 接口给 Crawler 使用
- Crawler 启用代理时自动注入 Playwright/requests 代理参数
- 与 crawlers/base_crawler.py 解耦，按需启用

适用场景
-------
- Crawler 类继承 ProxyMixin 后，自动获得代理能力
- 启用 COOKIE_AUTO_ENABLE_IP_PROXY=true 时生效
- 与 IPProxyPool 协作，自动取用/归还 IP

参考来源：MediaCrawler 项目架构思想（仅参考设计，未复制源码）
信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import os
from typing import Optional

from ..core.logger import logger
from .proxy_ip_pool import IPProxyPool
from .types import IpInfo


class ProxyMixin:
    """为 Crawler 提供代理 IP 能力的 Mixin。

    使用方式：
        class XxxCrawler(ProxyMixin, BaseCrawler):
            async def crawl(self):
                ip_info = await self.acquire_proxy()
                if ip_info:
                    proxy = ip_info.to_playwright_proxy()
                    # 在 Playwright context 中使用 proxy
                    try:
                        result = await self._do_request(proxy=proxy)
                        await self.release_proxy(ip_info, success=True)
                    except Exception:
                        await self.release_proxy(ip_info, success=False)
                        raise
    """

    _proxy_pool: Optional[IPProxyPool] = None
    _proxy_enabled: bool = os.getenv("COOKIE_AUTO_ENABLE_IP_PROXY", "false").lower() == "true"
    _provider_name: str = os.getenv("COOKIE_AUTO_IP_PROXY_PROVIDER_NAME", "kuaidaili")

    @classmethod
    def init_proxy_pool(cls) -> None:
        """初始化代理池（Crawler 启动时调用一次）。

        仅在启用代理时创建池实例。
        """
        if not cls._proxy_enabled:
            logger.info("代理 IP 未启用，跳过代理池初始化")
            return

        if cls._proxy_pool is None:
            cls._proxy_pool = IPProxyPool(provider_name=cls._provider_name)
            logger.info(f"代理池已创建: provider={cls._provider_name}")

    @classmethod
    async def start_proxy_pool(cls) -> None:
        """启动代理池（拉取初始 IP + 启动清理任务）。"""
        if cls._proxy_pool is None:
            cls.init_proxy_pool()
        if cls._proxy_pool is not None:
            await cls._proxy_pool.start()

    @classmethod
    async def stop_proxy_pool(cls) -> None:
        """停止代理池。"""
        if cls._proxy_pool is not None:
            await cls._proxy_pool.close()
            cls._proxy_pool = None

    async def acquire_proxy(self) -> Optional[IpInfo]:
        """从代理池取一个可用 IP。

        Returns:
            IpInfo 实例，未启用代理或无可用 IP 时返回 None
        """
        if not self._proxy_enabled or self._proxy_pool is None:
            return None

        try:
            ip_info = await self._proxy_pool.acquire()
            if ip_info is None:
                logger.warning("代理池无可用 IP")
            return ip_info
        except Exception as e:
            logger.error(f"取用代理 IP 异常: {e}")
            return None

    async def release_proxy(self, ip_info: IpInfo, success: bool = True) -> None:
        """归还代理 IP。

        Args:
            ip_info: 之前 acquire 的 IP
            success: 使用是否成功
        """
        if not self._proxy_enabled or self._proxy_pool is None:
            return

        try:
            await self._proxy_pool.release(ip_info, success=success)
        except Exception as e:
            logger.error(f"归还代理 IP 异常: {e}")

    def is_proxy_enabled(self) -> bool:
        """是否启用代理。"""
        return self._proxy_enabled
