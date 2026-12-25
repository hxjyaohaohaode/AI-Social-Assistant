"""代理 IP 池管理器。

设计要点
-------
- 维护一组可用的代理 IP，支持取用/归还/熔断/过期清理
- 当池中可用 IP 低于阈值时，自动从 Provider 拉取补充
- 同一 IP 连续失败 N 次自动熔断，进入冷却期
- 后台定时清理过期 IP（默认 60 秒间隔）
- 使用 asyncio.Lock 保证并发安全

适用场景
-------
- 爬虫并发任务多 IP 轮换
- 单 IP 限流时自动切换
- 反封禁策略的关键基础设施

参考来源：MediaCrawler 项目架构思想（仅参考设计，未复制源码）
信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from typing import List, Optional

from ..core.logger import logger
from .base_proxy import AbstractProxyProvider, ProxyProviderFactory
from .types import IpInfo, ProxyStatus


@dataclass
class _PoolEntry:
    """池中单个 IP 条目（可变状态）。"""

    info: IpInfo
    status: ProxyStatus = ProxyStatus.AVAILABLE
    fail_count: int = 0  # 连续失败次数
    success_count: int = 0  # 连续成功次数
    cooldown_until: float = 0.0  # 冷却到期时间戳（秒）
    last_used_at: float = 0.0  # 最后使用时间戳

    def is_expired(self) -> bool:
        """是否已过期（基于 info.expire_at）。"""
        return self.info.expire_at > 0 and time.time() > self.info.expire_at

    def is_in_cooldown(self) -> bool:
        """是否处于冷却期。"""
        return time.time() < self.cooldown_until


class IPProxyPool:
    """代理 IP 池管理器。

    职责：
    - 维护 IP 池，提供 acquire/release 接口
    - 池中 IP 不足时自动从 Provider 拉取
    - 失败累计达到阈值自动熔断
    - 后台定时清理过期 IP
    """

    def __init__(
        self,
        provider_name: str = "kuaidaili",
        pool_size: int = 5,
        min_available: int = 2,
        max_fail_count: int = 3,
        cooldown_seconds: int = 60,
        cleanup_interval: int = 60,
    ) -> None:
        """初始化代理池。

        Args:
            provider_name: Provider 名称（jishu_http / kuaidaili / xila）
            pool_size: 池目标大小（拉取时按此数量补充）
            min_available: 池中可用 IP 低于此阈值时触发补充
            max_fail_count: 连续失败多少次触发熔断
            cooldown_seconds: 熔断冷却时长（秒）
            cleanup_interval: 过期清理间隔（秒）
        """
        self._provider: AbstractProxyProvider = ProxyProviderFactory.create_provider(
            provider_name
        )
        self._pool_size = pool_size
        self._min_available = min_available
        self._max_fail_count = max_fail_count
        self._cooldown_seconds = cooldown_seconds
        self._cleanup_interval = cleanup_interval

        self._entries: List[_PoolEntry] = []
        self._lock = asyncio.Lock()
        self._cleanup_task: Optional[asyncio.Task] = None
        self._closed = False

    async def start(self) -> None:
        """启动代理池：拉取初始 IP + 启动定时清理任务。"""
        await self._refill()
        self._cleanup_task = asyncio.create_task(self._cleanup_loop())
        logger.info(
            f"代理池已启动: provider={self._provider.provider_name}, "
            f"pool_size={self._pool_size}"
        )

    async def acquire(self) -> Optional[IpInfo]:
        """从池中获取一个可用 IP。

        Returns:
            IpInfo 实例，无可用 IP 时返回 None
        """
        async with self._lock:
            now = time.time()
            for entry in self._entries:
                if entry.status != ProxyStatus.AVAILABLE:
                    continue
                if entry.is_expired():
                    entry.status = ProxyStatus.EXPIRED
                    continue
                if entry.is_in_cooldown():
                    continue

                entry.status = ProxyStatus.IN_USE
                entry.last_used_at = now
                logger.debug(f"取出代理 IP: {entry.info}")
                return entry.info

            # 池中无可用 IP，尝试补充
            logger.warning("代理池无可用 IP，尝试补充")
            await self._refill()

            # 再次尝试获取
            for entry in self._entries:
                if entry.status == ProxyStatus.AVAILABLE and not entry.is_expired():
                    entry.status = ProxyStatus.IN_USE
                    entry.last_used_at = now
                    return entry.info

            return None

    async def release(self, ip_info: IpInfo, success: bool = True) -> None:
        """归还 IP 并标记使用结果。

        Args:
            ip_info: 之前 acquire 的 IP
            success: 使用是否成功
        """
        async with self._lock:
            entry = self._find_entry(ip_info)
            if entry is None:
                logger.warning(f"归还的 IP 不在池中: {ip_info}")
                return

            if success:
                entry.fail_count = 0
                entry.success_count += 1
                entry.status = ProxyStatus.AVAILABLE
            else:
                entry.success_count = 0
                entry.fail_count += 1
                if entry.fail_count >= self._max_fail_count:
                    entry.status = ProxyStatus.BANNED
                    entry.cooldown_until = time.time() + self._cooldown_seconds
                    logger.warning(
                        f"代理 IP 熔断: {entry.info}，"
                        f"连续失败 {entry.fail_count} 次，冷却 {self._cooldown_seconds}s"
                    )
                else:
                    entry.status = ProxyStatus.FAILED
                    logger.info(
                        f"代理 IP 失败 {entry.fail_count}/{self._max_fail_count}: {entry.info}"
                    )

    async def close(self) -> None:
        """关闭代理池：停止清理任务、关闭 Provider。"""
        self._closed = True
        if self._cleanup_task and not self._cleanup_task.done():
            self._cleanup_task.cancel()
            try:
                await self._cleanup_task
            except asyncio.CancelledError:
                pass
        await self._provider.close()
        logger.info("代理池已关闭")

    # ---------------------- 内部辅助方法 ----------------------

    def _find_entry(self, ip_info: IpInfo) -> Optional[_PoolEntry]:
        """根据 IpInfo 查找池中条目（按 ip+port 唯一匹配）。"""
        for entry in self._entries:
            if entry.info.ip == ip_info.ip and entry.info.port == ip_info.port:
                return entry
        return None

    async def _refill(self) -> None:
        """从 Provider 拉取 IP 补充池中（按 pool_size - 当前可用数量）。"""
        available = sum(
            1
            for e in self._entries
            if e.status == ProxyStatus.AVAILABLE and not e.is_expired()
        )
        if available >= self._min_available:
            return

        need = self._pool_size - available
        if need <= 0:
            return

        try:
            new_ips = await self._provider.fetch(count=need)
            for ip in new_ips:
                self._entries.append(_PoolEntry(info=ip))
            logger.info(f"代理池补充 {len(new_ips)} 个 IP，当前总数 {len(self._entries)}")
        except Exception as e:
            logger.error(f"代理池补充失败: {e}")

    async def _cleanup_loop(self) -> None:
        """定时清理过期/冷却到期的 IP。"""
        while not self._closed:
            try:
                await asyncio.sleep(self._cleanup_interval)
                async with self._lock:
                    now = time.time()
                    # 1. 移除已过期的 IP
                    before = len(self._entries)
                    self._entries = [
                        e for e in self._entries if not e.is_expired()
                    ]
                    expired_count = before - len(self._entries)
                    # 2. 冷却到期的 IP 恢复为 AVAILABLE
                    recovered = 0
                    for e in self._entries:
                        if (
                            e.status == ProxyStatus.BANNED
                            and not e.is_in_cooldown()
                        ):
                            e.status = ProxyStatus.AVAILABLE
                            e.fail_count = 0
                            recovered += 1
                    if expired_count > 0 or recovered > 0:
                        logger.info(
                            f"代理池清理: 移除过期 {expired_count} 个，"
                            f"恢复冷却 {recovered} 个"
                        )
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"代理池清理任务异常: {e}")
