"""代理 IP Provider 抽象基类与工厂。

设计要点
-------
- 抽象基类 AbstractProxyProvider 定义统一接口：fetch / release / health_check
- 工厂类 ProxyProviderFactory 按 provider_name 创建实例
- 内置 3 个 Provider：极速 HTTP、快代理、夕拉
- 所有 Provider 通过环境变量读取 API Key / 订单号等敏感信息
- 与 core/config.py 互补：core 提供静态配置，本模块按需实例化

参考来源：MediaCrawler 项目架构思想（仅参考设计，未复制源码）
信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import abc
from typing import List, Optional

from .types import IpInfo


class AbstractProxyProvider(abc.ABC):
    """代理 IP Provider 抽象基类。

    所有 Provider 必须实现以下方法：
    - fetch(count): 拉取代理 IP 列表
    - release(ip_info): 释放 IP（不释放则等待自动过期）
    - health_check(): 健康检查（可选，默认返回 True）
    """

    provider_name: str = "abstract"

    @abc.abstractmethod
    async def fetch(self, count: int = 1) -> List[IpInfo]:
        """拉取代理 IP 列表。

        Args:
            count: 需要的 IP 数量

        Returns:
            IpInfo 列表，失败返回空列表
        """
        raise NotImplementedError

    @abc.abstractmethod
    async def release(self, ip_info: IpInfo) -> None:
        """释放代理 IP（部分 Provider 需要主动释放以节省配额）。

        Args:
            ip_info: 要释放的 IP 信息
        """
        raise NotImplementedError

    async def health_check(self) -> bool:
        """健康检查（可选实现）。

        Returns:
            True 表示 Provider API 可用
        """
        return True

    async def close(self) -> None:
        """关闭 Provider 释放资源（如 httpx.AsyncClient）。"""
        pass


class ProxyProviderFactory:
    """代理 IP Provider 工厂。"""

    @staticmethod
    def create_provider(provider_name: str) -> AbstractProxyProvider:
        """根据名称创建 Provider 实例。

        Args:
            provider_name: Provider 名称，支持 "jishu_http" / "kuaidaili" / "xila"

        Returns:
            AbstractProxyProvider 实例

        Raises:
            ValueError: 未知 Provider 名称
        """
        name = provider_name.lower().strip()

        if name in ("jishu_http", "jishu", "极搜"):
            from .providers.jishu_http_proxy import JishuHttpProxyProvider

            return JishuHttpProxyProvider()

        if name in ("kuaidaili", "kdl", "快代理"):
            from .providers.kuaidaili_proxy import KuaidailiProxyProvider

            return KuaidailiProxyProvider()

        if name in ("xila", "夕拉"):
            from .providers.xila_proxy import XilaProxyProvider

            return XilaProxyProvider()

        raise ValueError(
            f"未知代理 IP Provider: {provider_name}，"
            f"支持: jishu_http / kuaidaili / xila"
        )
