"""PostgreSQL 存储实现（对齐主项目 crawl_results schema）。

设计要点：
- 与主项目共享 PostgreSQL 数据库
- 严格对齐 crawl_results 表 schema（与 crawl_worker._record_crawl_results 一致）
- 使用 sqlalchemy text() 执行原生 SQL（避免 ORM 依赖）
- 异常降级：失败时记录日志但不中断业务
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text

from ..core.db import get_session
from ..core.logger import logger
from .base_store import AbstractStore


class PgStore(AbstractStore):
    """PostgreSQL 存储实现。"""

    async def store_content(self, content_item: dict[str, Any]) -> str | None:
        """存储内容到 crawl_results 表。

        Schema 对齐（与 crawl_worker._record_crawl_results 完全一致）：
            id / platform / crawl_type / keyword / creator_id / platform_note_id
            title / content / author_name / author_id
            like_count / comment_count / share_count / collect_count
            publish_time / raw_json / analyzed / created_at
        """
        crawl_id = str(uuid.uuid4())
        try:
            async with get_session() as session:
                await session.execute(
                    text("""
                        INSERT INTO crawl_results
                        (id, platform, crawl_type, keyword, creator_id, platform_note_id,
                         title, content, author_name, author_id,
                         like_count, comment_count, share_count, collect_count,
                         publish_time, raw_json, analyzed, created_at)
                        VALUES
                        (:id, :platform, :crawl_type, :keyword, :creator_id, :platform_note_id,
                         :title, :content, :author_name, :author_id,
                         :like_count, :comment_count, :share_count, :collect_count,
                         :publish_time, :raw_json, false, :created_at)
                    """),
                    {
                        "id": crawl_id,
                        "platform": content_item.get("platform", ""),
                        "crawl_type": content_item.get("crawl_type", "search"),
                        "keyword": content_item.get("keyword"),
                        "creator_id": content_item.get("creator_id"),
                        "platform_note_id": content_item.get("platform_note_id"),
                        "title": content_item.get("title", ""),
                        "content": content_item.get("content", ""),
                        "author_name": content_item.get("author_name", ""),
                        "author_id": content_item.get("author_id", ""),
                        "like_count": int(content_item.get("like_count", 0) or 0),
                        "comment_count": int(content_item.get("comment_count", 0) or 0),
                        "share_count": int(content_item.get("share_count", 0) or 0),
                        "collect_count": int(content_item.get("collect_count", 0) or 0),
                        "publish_time": content_item.get("publish_time"),
                        "raw_json": json.dumps(
                            content_item.get("raw_json", {}),
                            ensure_ascii=False,
                        ),
                        "created_at": datetime.now(timezone.utc),
                    },
                )
            logger.debug(
                f"内容已存储 crawl_id={crawl_id} platform={content_item.get('platform')}"
            )
            return crawl_id
        except Exception as exc:
            logger.error(f"存储内容失败: {exc}", exc_info=True)
            return None

    async def store_comment(self, comment_item: dict[str, Any]) -> str | None:
        """存储评论到 crawl_comments 表。

        Schema（独立评论表，避免与 crawl_results 混淆）：
            id / platform / note_id / comment_id / parent_comment_id
            content / author_name / author_id
            like_count / sub_comment_count / pictures
            publish_time / raw_json / created_at
        """
        comment_id = str(uuid.uuid4())
        try:
            async with get_session() as session:
                await session.execute(
                    text("""
                        INSERT INTO crawl_comments
                        (id, platform, note_id, comment_id, parent_comment_id,
                         content, author_name, author_id,
                         like_count, sub_comment_count, pictures,
                         publish_time, raw_json, created_at)
                        VALUES
                        (:id, :platform, :note_id, :comment_id, :parent_comment_id,
                         :content, :author_name, :author_id,
                         :like_count, :sub_comment_count, :pictures,
                         :publish_time, :raw_json, :created_at)
                    """),
                    {
                        "id": comment_id,
                        "platform": comment_item.get("platform", ""),
                        "note_id": comment_item.get("note_id", ""),
                        "comment_id": comment_item.get("comment_id", ""),
                        "parent_comment_id": comment_item.get("parent_comment_id", "0"),
                        "content": comment_item.get("content", ""),
                        "author_name": comment_item.get("author_name", ""),
                        "author_id": comment_item.get("author_id", ""),
                        "like_count": int(comment_item.get("like_count", 0) or 0),
                        "sub_comment_count": int(
                            comment_item.get("sub_comment_count", 0) or 0
                        ),
                        "pictures": comment_item.get("pictures", ""),
                        "publish_time": comment_item.get("publish_time"),
                        "raw_json": json.dumps(
                            comment_item.get("raw_json", {}),
                            ensure_ascii=False,
                        ),
                        "created_at": datetime.now(timezone.utc),
                    },
                )
            logger.debug(
                f"评论已存储 comment_id={comment_id} platform={comment_item.get('platform')}"
            )
            return comment_id
        except Exception as exc:
            logger.error(f"存储评论失败: {exc}", exc_info=True)
            return None

    async def store_creator(self, creator_item: dict[str, Any]) -> str | None:
        """存储创作者信息到 crawl_creators 表（用于竞品监测）。"""
        creator_id = str(uuid.uuid4())
        try:
            async with get_session() as session:
                await session.execute(
                    text("""
                        INSERT INTO crawl_creators
                        (id, platform, creator_id, nickname, avatar, signature,
                         follower_count, following_count, note_count,
                         raw_json, crawled_at, created_at)
                        VALUES
                        (:id, :platform, :creator_id, :nickname, :avatar, :signature,
                         :follower_count, :following_count, :note_count,
                         :raw_json, :crawled_at, :created_at)
                    """),
                    {
                        "id": creator_id,
                        "platform": creator_item.get("platform", ""),
                        "creator_id": creator_item.get("creator_id", ""),
                        "nickname": creator_item.get("nickname", ""),
                        "avatar": creator_item.get("avatar", ""),
                        "signature": creator_item.get("signature", ""),
                        "follower_count": int(
                            creator_item.get("follower_count", 0) or 0
                        ),
                        "following_count": int(
                            creator_item.get("following_count", 0) or 0
                        ),
                        "note_count": int(creator_item.get("note_count", 0) or 0),
                        "raw_json": json.dumps(
                            creator_item.get("raw_json", {}),
                            ensure_ascii=False,
                        ),
                        "crawled_at": datetime.now(timezone.utc),
                        "created_at": datetime.now(timezone.utc),
                    },
                )
            logger.debug(
                f"创作者已存储 creator_id={creator_id} platform={creator_item.get('platform')}"
            )
            return creator_id
        except Exception as exc:
            logger.error(f"存储创作者失败: {exc}", exc_info=True)
            return None
