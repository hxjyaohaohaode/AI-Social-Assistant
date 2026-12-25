"""Redis 缓存实现。

设计要点：
- 基于 redis-py 同步客户端
- B5：JSON 序列化（json.dumps(default=str) / json.loads），
      替换原先的 pickle（消除反序列化任意代码执行风险）
- B5：读到旧 pickle 数据（JSON 解析失败）则删除该键并返回 miss（自愈）
- B5：KEYS 改为 SCAN_ITER（兼容 Redis Cluster/云 Redis，不阻塞主线程）
- 连接信息从 core.config.STATIC_CONFIG 读取

适用场景：
- 多进程共享缓存
- 分布式部署
- 大规模数据缓存

依赖：redis>=4.0（已在 requirements.txt 声明）

信息时效: 截至 2026-08-22
"""

from __future__ import annotations

import json
from typing import Any, List

from redis import Redis

from ..core.config import STATIC_CONFIG
from ..core.logger import logger
from .abs_cache import AbstractCache


class RedisCache(AbstractCache):
    """Redis 缓存实现。"""

    def __init__(self) -> None:
        """初始化 Redis 缓存，从 STATIC_CONFIG 读取连接信息。"""
        self._redis_client = self._connect_redis()

    @staticmethod
    def _connect_redis() -> Redis:
        """连接 Redis，返回 redis 客户端。

        连接信息从 core.config.STATIC_CONFIG.redis_url 解析。
        支持 redis://[:password@]host:port/db 格式。

        Returns:
            Redis 客户端实例
        """
        redis_url = STATIC_CONFIG.redis_url
        try:
            client = Redis.from_url(
                redis_url,
                decode_responses=False,
                socket_timeout=5,
                socket_connect_timeout=5,
                retry_on_timeout=True,
            )
            # 测试连接
            client.ping()
            logger.info(f"Redis 缓存已连接: {redis_url.split('@')[-1] if '@' in redis_url else redis_url}")
            return client
        except Exception as exc:
            logger.error(f"Redis 连接失败: {exc}")
            raise

    def get(self, key: str) -> Any:
        """从缓存获取键的值并反序列化（B5：JSON，兼容旧 pickle 自愈删除）。"""
        value = self._redis_client.get(key)
        if value is None:
            return None
        if isinstance(value, bytes):
            value = value.decode("utf-8", errors="replace")
        try:
            return json.loads(value)
        except (ValueError, TypeError):
            # 旧版 pickle 数据无法按 JSON 解析：删除该键返回 miss（自愈迁移）
            logger.warning(f"缓存键 {key!r} 含旧格式数据，已删除并视为未命中")
            self._redis_client.delete(key)
            return None

    def set(self, key: str, value: Any, expire_time: int) -> None:
        """设置缓存键值对并序列化（B5：json.dumps(default=str)）。"""
        self._redis_client.set(
            key,
            json.dumps(value, ensure_ascii=False, default=str),
            ex=expire_time,
        )

    def keys(self, pattern: str) -> List[str]:
        """获取匹配模式的所有键。

        B5：改用 scan_iter 增量遍历（替代 KEYS 全量命令，
        兼容 Redis Cluster/云 Redis，避免大库阻塞）。
        """
        keys_list: List[str] = []
        for key in self._redis_client.scan_iter(match=pattern, count=100):
            keys_list.append(key.decode() if isinstance(key, bytes) else key)
        return keys_list

    def delete(self, pattern: str) -> int:
        """删除匹配模式的所有键。

        Returns:
            删除的键数量
        """
        keys = self.keys(pattern)
        if keys:
            return self._redis_client.delete(*keys)
        return 0

    def close(self) -> None:
        """关闭 Redis 连接。"""
        if self._redis_client:
            self._redis_client.close()
