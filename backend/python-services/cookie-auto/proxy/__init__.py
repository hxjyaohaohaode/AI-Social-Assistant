"""代理 IP 池系统模块。

设计要点
-------
- 提供统一的代理 IP 抽象接口（AbstractProxyProvider）
- 内置 IP 池管理（IPProxyPool）：取/还/熔断/健康检查
- 通过 Mixin 模式向 Crawler 注入代理能力（ProxyMixin）
- 支持 3 个 Provider：极速 HTTP、快代理、夕拉
- 配置通过环境变量切换：COOKIE_AUTO_IP_PROXY_PROVIDER_NAME

来源：参考 MediaCrawler 架构思想自研实现（通用模式，无平台特定代码）
信息时效: 截至 2026-07-28
"""

from __future__ import annotations

from .base_proxy import AbstractProxyProvider, ProxyProviderFactory
from .proxy_ip_pool import IPProxyPool
from .proxy_mixin import ProxyMixin
from .types import IpInfo, ProxyStatus

__all__ = [
    "AbstractProxyProvider",
    "ProxyProviderFactory",
    "IPProxyPool",
    "ProxyMixin",
    "IpInfo",
    "ProxyStatus",
]
