"""采集器抽象基类。

设计要点：
- 统一抽象基类（参考 MediaCrawler 的 AbstractCrawler 模式）
- 三种采集模式：关键词搜索 / 指定帖子 / 创作者主页
- 各平台采集器继承实现
- 仅参考 MediaCrawler 架构，代码重写（License 合规）
"""

from __future__ import annotations

import abc
from dataclasses import dataclass, field
from typing import Any


@dataclass
class CrawlResult:
    """采集结果。"""

    platform: str
    crawl_type: str  # search / detail / creator
    keyword: str | None = None
    creator_id: str | None = None
    platform_note_id: str | None = None

    # 内容字段
    title: str = ""
    content: str = ""
    author_name: str = ""
    author_id: str = ""

    # 互动数据（用于数据校准）
    like_count: int = 0
    comment_count: int = 0
    share_count: int = 0
    collect_count: int = 0
    play_count: int = 0
    follower_count: int = 0

    # 时间字段
    publish_time: str | None = None

    # 原始数据
    raw_json: dict[str, Any] = field(default_factory=dict)

    # 评论列表（crawl_type=comments 时）
    comments: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class CrawlTask:
    """采集任务。"""

    task_id: str
    platform: str
    crawl_type: str  # search / detail / creator / comments
    keyword: str | None = None
    creator_id: str | None = None
    platform_note_id: str | None = None
    limit: int = 20
    account: str | None = None  # 使用的 Cookie 账号
    # C4 契约扩展：内容直达 URL 与分页偏移（各爬取器按需消费，默认不启用）
    content_url: str | None = None
    offset: int | None = None


class BaseCrawler(abc.ABC):
    """采集器抽象基类。"""

    platform: str = ""

    @abc.abstractmethod
    async def crawl_search(self, task: CrawlTask, cookie_json: str) -> list[CrawlResult]:
        """关键词搜索采集。"""
        raise NotImplementedError

    @abc.abstractmethod
    async def crawl_detail(self, task: CrawlTask, cookie_json: str) -> CrawlResult | None:
        """指定帖子详情采集。"""
        raise NotImplementedError

    @abc.abstractmethod
    async def crawl_creator(self, task: CrawlTask, cookie_json: str) -> list[CrawlResult]:
        """创作者主页采集（用于竞品监测）。"""
        raise NotImplementedError

    @abc.abstractmethod
    async def crawl_comments(self, task: CrawlTask, cookie_json: str) -> list[dict[str, Any]]:
        """评论采集（用于舆情分析）。"""
        raise NotImplementedError

    async def crawl(self, task: CrawlTask, cookie_json: str) -> list[CrawlResult]:
        """统一采集入口（根据 crawl_type 路由）。"""
        if task.crawl_type == "search":
            return await self.crawl_search(task, cookie_json)
        elif task.crawl_type == "detail":
            result = await self.crawl_detail(task, cookie_json)
            return [result] if result else []
        elif task.crawl_type == "creator":
            return await self.crawl_creator(task, cookie_json)
        elif task.crawl_type == "comments":
            comments = await self.crawl_comments(task, cookie_json)
            # 评论采集返回为 CrawlResult 列表（仅填充 comments 字段）
            return [CrawlResult(
                platform=self.platform,
                crawl_type="comments",
                platform_note_id=task.platform_note_id,
                comments=comments,
            )]
        else:
            raise ValueError(f"不支持的采集类型: {task.crawl_type}")
