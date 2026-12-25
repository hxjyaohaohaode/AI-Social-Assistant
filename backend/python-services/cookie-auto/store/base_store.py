"""存储抽象基类（参考 MediaCrawler 的 AbstractStore 架构模式，重写实现）。

设计要点：
- 定义三个核心存储接口：store_content / store_comment / store_creator
- 与 BaseCrawler 的 CrawlResult 数据结构对齐
- 不绑定特定数据库（PG/MongoDB/CSV 均可实现）
"""

from __future__ import annotations

import abc
from typing import Any


class AbstractStore(abc.ABC):
    """存储抽象基类。"""

    @abc.abstractmethod
    async def store_content(self, content_item: dict[str, Any]) -> str | None:
        """存储内容（笔记/视频/微博等）。

        Args:
            content_item: 内容字段（已对齐 crawl_results schema）

        Returns:
            存储记录的 ID，失败返回 None
        """
        raise NotImplementedError

    @abc.abstractmethod
    async def store_comment(self, comment_item: dict[str, Any]) -> str | None:
        """存储评论。

        Args:
            comment_item: 评论字段

        Returns:
            存储记录的 ID，失败返回 None
        """
        raise NotImplementedError

    @abc.abstractmethod
    async def store_creator(self, creator_item: dict[str, Any]) -> str | None:
        """存储创作者信息（用于竞品监测）。

        Args:
            creator_item: 创作者字段

        Returns:
            存储记录的 ID，失败返回 None
        """
        raise NotImplementedError


class StoreFactory:
    """存储工厂（单例模式）。"""

    _instance: AbstractStore | None = None

    @classmethod
    def create_store(cls) -> AbstractStore:
        """创建存储实例（默认 PostgreSQL 实现）。"""
        if cls._instance is None:
            from .pg_store import PgStore

            cls._instance = PgStore()
        return cls._instance

    @classmethod
    def reset(cls) -> None:
        """重置单例（用于测试）。"""
        cls._instance = None
