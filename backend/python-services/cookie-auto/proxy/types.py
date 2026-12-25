"""代理 IP 类型定义。

设计要点
-------
- 使用 dataclass 定义不可变的 IP 信息结构
- 使用 Enum 表示 IP 在池中的状态
- 字段命名与 Playwright/requests 代理参数格式对齐

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Optional


class ProxyStatus(str, Enum):
    """代理 IP 在池中的状态。"""

    AVAILABLE = "available"  # 可用
    IN_USE = "in_use"  # 使用中
    FAILED = "failed"  # 失败（连续失败未达熔断阈值）
    BANNED = "banned"  # 熔断（连续失败达到阈值，进入冷却）
    EXPIRED = "expired"  # 已过期（IP 失效）


@dataclass(frozen=True)
class IpInfo:
    """代理 IP 信息（不可变）。

    Attributes:
        ip: IP 地址（如 "1.2.3.4"）
        port: 端口
        username: 认证用户名（可选）
        password: 认证密码（可选）
        region: 归属地区域（如 "北京"）
        expire_at: 过期时间戳（秒），0 表示无过期
        source: 来源 Provider 名称（如 "kuaidaili"）
    """

    ip: str
    port: int
    username: Optional[str] = None
    password: Optional[str] = None
    region: str = ""
    expire_at: int = 0
    source: str = ""

    def to_playwright_proxy(self) -> dict:
        """转换为 Playwright proxy 参数格式。

        Returns:
            Playwright proxy 字典，可直接传给 context = browser.new_context(proxy=...)
        """
        proxy_dict: dict = {"server": f"http://{self.ip}:{self.port}"}
        if self.username and self.password:
            proxy_dict["username"] = self.username
            proxy_dict["password"] = self.password
        return proxy_dict

    def to_requests_proxies(self) -> dict:
        """转换为 requests/httpx 代理参数格式。

        Returns:
            {"http://": "...", "https://": "..."} 字典
        """
        auth = ""
        if self.username and self.password:
            auth = f"{self.username}:{self.password}@"
        url = f"http://{auth}{self.ip}:{self.port}"
        return {"http://": url, "https://": url}

    def __str__(self) -> str:
        auth = f"{self.username}:***@" if self.username else ""
        return f"{self.ip}:{self.port}({auth}{self.region})"
