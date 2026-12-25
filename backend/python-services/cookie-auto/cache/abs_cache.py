"""缓存抽象基类。

设计要点：
- 定义统一的缓存接口契约
- 所有缓存实现必须继承此抽象类
- 提供 get/set/keys 三个核心方法

来源：参考 MediaCrawler 架构思想自研实现（通用模式，无平台特定代码）
信息时效: 截至 2026-07-28
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, List, Optional


class AbstractCache(ABC):
    """缓存抽象基类。

    所有缓存实现（本地内存、Redis 等）必须继承此类并实现三个核心方法。
    """

    @abstractmethod
    def get(self, key: str) -> Optional[Any]:
        """从缓存获取键的值。

        Args:
            key: 缓存键

        Returns:
            缓存值，不存在返回 None
        """
        raise NotImplementedError

    @abstractmethod
    def set(self, key: str, value: Any, expire_time: int) -> None:
        """设置缓存键值对。

        Args:
            key: 缓存键
            value: 缓存值
            expire_time: 过期时间（秒）
        """
        raise NotImplementedError

    @abstractmethod
    def keys(self, pattern: str) -> List[str]:
        """获取匹配模式的所有键。

        Args:
            pattern: 匹配模式（支持 * 通配符）

        Returns:
            匹配的键列表
        """
        raise NotImplementedError
