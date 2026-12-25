"""采集 Worker（处理公开数据采集任务）。

设计要点：
- 三种采集模式：search / detail / creator
- 平台级并发：同平台串行，不同平台并发
- 采集结果写入 crawl_results 表
- 用于竞品监测、舆情预警、热点追踪
"""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text

from ..core.db import get_session
from ..core.logger import audit_log, logger
from ..core.redis_client import acquire_task_lock, publish_webhook_event, release_task_lock
from ..crawlers.base_crawler import CrawlResult, CrawlTask
from ..uploaders.cookie_pool import get_cookie_pool


class CrawlWorker:
    """采集 Worker。"""

    async def execute_crawl(self, task: CrawlTask) -> list[CrawlResult]:
        """执行采集任务。"""
        logger.info(f"开始采集: platform={task.platform} type={task.crawl_type}")

        lock_key = f"crawl:{task.task_id}"
        if not await acquire_task_lock(lock_key, ttl=1800):
            logger.warning(f"采集任务已被锁定: {task.task_id}")
            return []

        try:
            # 获取 Cookie
            cookie_json = await self._get_cookie_for_task(task)
            if not cookie_json:
                logger.warning(f"无可用 Cookie: platform={task.platform}")
                return []

            # 调用平台采集器（实际实现需调用各平台 crawler）
            # TODO: crawler = self._get_crawler(task.platform)
            # results = await crawler.crawl(task, cookie_json)
            results = await self._call_platform_crawl(task, cookie_json)

            # 写入 crawl_results 表
            await self._record_crawl_results(task, results)

            # Webhook 通知
            await publish_webhook_event(
                "crawl-completed",
                {
                    "task_id": task.task_id,
                    "platform": task.platform,
                    "crawl_type": task.crawl_type,
                    "results_count": len(results),
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                },
            )

            await audit_log(
                action="crawl_completed",
                resource_type="crawl_task",
                resource_id=task.task_id,
                details={
                    "platform": task.platform,
                    "type": task.crawl_type,
                    "results_count": len(results),
                },
            )

            return results

        finally:
            await release_task_lock(lock_key)

    async def _get_cookie_for_task(self, task: CrawlTask) -> str | None:
        """为采集任务获取可用 Cookie。"""
        cookie_pool = get_cookie_pool()

        if task.account:
            # 指定账号
            is_valid = await cookie_pool.check_cookie_realtime(task.platform, task.account)
            if is_valid:
                return await self._get_cookie_data(task.platform, task.account)
            # 指定账号失效，尝试轮换
            alt_account = await cookie_pool.find_alternative_account(task.platform, task.account)
            if alt_account:
                task.account = alt_account
                return await self._get_cookie_data(task.platform, alt_account)
        else:
            # 未指定账号，从池中取一个
            async with get_session() as session:
                result = await session.execute(
                    text("""
                        SELECT account_name FROM cookies
                        WHERE platform = :platform AND status = 'valid'
                        ORDER BY last_crawl_at ASC NULLS FIRST
                        LIMIT 1
                    """),
                    {"platform": task.platform},
                )
                row = result.fetchone()
                if row:
                    task.account = row[0]
                    return await self._get_cookie_data(task.platform, row[0])

        return None

    async def _call_platform_crawl(
        self,
        task: CrawlTask,
        cookie_json: str,
    ) -> list[CrawlResult]:
        """调用平台采集器执行采集（通过 CrawlerRegistry 路由）。

        路由逻辑：
        1. 从 CrawlerRegistry 获取平台采集器实例
        2. 调用 crawler.crawl(task, cookie_json) 统一入口
        3. crawl() 内部根据 task.crawl_type 自动路由到
           crawl_search/crawl_detail/crawl_creator/crawl_comments
        """
        from ..crawlers.registry import get_crawler_registry

        registry = get_crawler_registry()
        crawler = registry.get_crawler(task.platform)

        if crawler is None:
            logger.error(f"平台 {task.platform} 未注册采集器")
            return []

        try:
            results = await crawler.crawl(task, cookie_json)
            logger.info(
                f"采集完成 platform={task.platform} type={task.crawl_type} "
                f"count={len(results)}"
            )
            return results
        except Exception as exc:
            logger.error(
                f"采集器执行异常 platform={task.platform}: {exc}",
                exc_info=True,
            )
            return []

    async def _record_crawl_results(
        self,
        task: CrawlTask,
        results: list[CrawlResult],
    ) -> None:
        """写入采集结果到 crawl_results 表。"""
        if not results:
            return

        async with get_session() as session:
            for result in results:
                crawl_id = str(uuid.uuid4())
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
                        "platform": result.platform,
                        "crawl_type": result.crawl_type,
                        "keyword": result.keyword,
                        "creator_id": result.creator_id,
                        "platform_note_id": result.platform_note_id,
                        "title": result.title,
                        "content": result.content,
                        "author_name": result.author_name,
                        "author_id": result.author_id,
                        "like_count": result.like_count,
                        "comment_count": result.comment_count,
                        "share_count": result.share_count,
                        "collect_count": result.collect_count,
                        "publish_time": result.publish_time,
                        # C6：dict 参数统一先 json.dumps（与 pg_store 口径一致）
                        "raw_json": json.dumps(result.raw_json or {}, ensure_ascii=False, default=str),
                        "created_at": datetime.now(timezone.utc),
                    },
                )

    async def _get_cookie_data(self, platform: str, account: str) -> str | None:
        """获取 Cookie JSON 数据（A3：静态密文自动解密，历史明文原样返回）。"""
        from ..core.crypto import decrypt_cookie_json_or_passthrough

        async with get_session() as session:
            result = await session.execute(
                text("""
                    SELECT cookie_json FROM cookies
                    WHERE platform = :platform AND account_name = :account
                    LIMIT 1
                """),
                {"platform": platform, "account": account},
            )
            row = result.fetchone()
            if not row:
                return None
            # 解密失败（无前缀）视为历史明文原样返回；明文绝不写入日志
            return decrypt_cookie_json_or_passthrough(row[0])[0] or None


# 全局单例
_crawl_worker: CrawlWorker | None = None


def get_crawl_worker() -> CrawlWorker:
    """获取采集 Worker 单例。"""
    global _crawl_worker
    if _crawl_worker is None:
        _crawl_worker = CrawlWorker()
    return _crawl_worker
