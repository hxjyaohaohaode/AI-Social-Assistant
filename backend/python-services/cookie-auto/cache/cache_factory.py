"""缓存工厂。

设计要点：
- 工厂模式按需创建缓存实例
- 支持 memory（本地内存）和 redis 两种类型
- 默认使用 memory（无需额外依赖）
- Redis 类型自动从 core.config 读取连接信息

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

from typing import Any


class CacheFactory:
    """缓存工厂类。"""

    @staticmethod
    def create_cache(cache_type: str, *args: Any, **kwargs: Any) -> Any:
        """创建缓存实例。

        Args:
            cache_type: 缓存类型，"memory" 或 "redis"
            *args: 位置参数（透传给缓存构造函数）
            **kwargs: 关键字参数（透传给缓存构造函数）

        Returns:
            缓存实例

        Raises:
            ValueError: 未知缓存类型
        """
        if cache_type == "memory":
            from .local_cache import ExpiringLocalCache

            return ExpiringLocalCache(*args, **kwargs)
        elif cache_type == "redis":
            from .redis_cache import RedisCache

            return RedisCache()
        else:
            raise ValueError(f"未知缓存类型: {cache_type}")
