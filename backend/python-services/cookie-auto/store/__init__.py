"""统一数据存储层。

设计要点：
- 仅参考 MediaCrawler 的 store/ 架构模式（AbstractStore 工厂模式）
- 不复制 MediaCrawler 任何源码
- 所有平台共用统一的 PgStore 实现（CrawlResult 结构已平台无关）
- 对齐主项目 crawl_results / publish_records / cookies 表 schema

模块结构：
    base_store.py  - 抽象基类（定义 store_content/store_comment/store_creator 接口）
    pg_store.py    - PostgreSQL 实现（对齐主项目 schema）
    factory.py     - 存储工厂（单例模式，避免重复创建连接）
"""

from __future__ import annotations

from .base_store import AbstractStore, StoreFactory
from .pg_store import PgStore

__all__ = [
    "AbstractStore",
    "PgStore",
    "StoreFactory",
    "get_store",
]


def get_store() -> AbstractStore:
    """获取存储实例（PostgreSQL 实现，对齐主项目 schema）。"""
    return StoreFactory.create_store()
