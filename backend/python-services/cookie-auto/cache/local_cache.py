"""本地内存缓存实现。

设计要点：
- 基于 dict + 过期时间戳实现
- 后台定时清理过期键（默认 10 秒间隔）
- 支持通配符模式匹配键
- 进程内缓存，重启后失效

适用场景：
- 短期缓存（签名参数、Cookie 状态等）
- 单进程场景（多进程需用 Redis）
- 开发环境（无 Redis 依赖）

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import asyncio
import time
from typing import Any, Dict, List, Optional, Tuple

from .abs_cache import AbstractCache


class ExpiringLocalCache(AbstractCache):
    """带过期时间的本地内存缓存。"""

    def __init__(self, cron_interval: int = 10) -> None:
        """初始化本地缓存。

        Args:
            cron_interval: 定时清理间隔（秒），默认 10 秒
        """
        self._cron_interval = cron_interval
        self._cache_container: Dict[str, Tuple[Any, float]] = {}
        self._cron_task: Optional[asyncio.Task] = None
        # 启动定时清理任务
        self._schedule_clear()

    def __del__(self) -> None:
        """析构函数，清理定时任务。"""
        if self._cron_task is not None:
            self._cron_task.cancel()

    def get(self, key: str) -> Optional[Any]:
        """从缓存获取键的值。"""
        value, expire_time = self._cache_container.get(key, (None, 0))
        if value is None:
            return None

        # 键已过期，删除并返回 None
        if expire_time < time.time():
            del self._cache_container[key]
            return None

        return value

    def set(self, key: str, value: Any, expire_time: int) -> None:
        """设置缓存键值对。"""
        self._cache_container[key] = (value, time.time() + expire_time)

    def keys(self, pattern: str) -> List[str]:
        """获取匹配模式的所有键。"""
        if pattern == "*":
            return list(self._cache_container.keys())

        # 通配符替换
        if "*" in pattern:
            pattern = pattern.replace("*", "")

        return [key for key in self._cache_container.keys() if pattern in key]

    def _schedule_clear(self) -> None:
        """启动定时清理任务。"""
        try:
            loop = asyncio.get_event_loop()
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)

        self._cron_task = loop.create_task(self._start_clear_cron())

    def _clear(self) -> None:
        """根据过期时间清理缓存。"""
        # 复制 keys 避免运行时修改字典
        for key in list(self._cache_container.keys()):
            value, expire_time = self._cache_container[key]
            if expire_time < time.time():
                del self._cache_container[key]

    async def _start_clear_cron(self) -> None:
        """启动定时清理任务。"""
        while True:
            self._clear()
            await asyncio.sleep(self._cron_interval)
