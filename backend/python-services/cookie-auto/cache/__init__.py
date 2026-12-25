"""缓存系统模块。

设计要点：
- 提供统一的缓存抽象接口（AbstractCache）
- 支持两种实现：本地内存缓存（ExpiringLocalCache）和 Redis 缓存（RedisCache）
- 通过 CacheFactory 工厂模式按需创建
- 用于爬虫结果缓存、签名缓存、Cookie 状态缓存等场景

来源：参考 MediaCrawler 架构思想自研实现
信息时效: 截至 2026-07-28
"""

from .abs_cache import AbstractCache
from .cache_factory import CacheFactory
from .local_cache import ExpiringLocalCache
from .redis_cache import RedisCache

__all__ = [
    "AbstractCache",
    "CacheFactory",
    "ExpiringLocalCache",
    "RedisCache",
]
