"""CLI 采集入口（主项目 child_process.spawn 调用）。

用法：
    python -m cli.crawl --platform xhs --type search --keyword "AI工具"
    python -m cli.crawl --platform xhs --type detail --note-id xxx
    python -m cli.crawl --platform xhs --type creator --creator-id xxx
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import uuid

from core import close_db, close_redis, init_db, logger
from crawlers.base_crawler import CrawlTask
from workers.crawl_worker import get_crawl_worker


async def main() -> int:
    parser = argparse.ArgumentParser(description="Cookie 自动化采集")
    parser.add_argument("--platform", required=True, help="平台名")
    parser.add_argument("--type", default="search", help="采集类型: search/detail/creator/comments")
    parser.add_argument("--keyword", default=None, help="搜索关键词")
    parser.add_argument("--creator-id", default=None, help="创作者 ID")
    parser.add_argument("--note-id", default=None, help="帖子/视频 ID")
    parser.add_argument("--limit", type=int, default=20, help="采集数量")
    parser.add_argument("--account", default=None, help="使用的 Cookie 账号")

    args = parser.parse_args()

    await init_db()
    from core.redis_client import get_redis
    await get_redis()

    try:
        task = CrawlTask(
            task_id=str(uuid.uuid4()),
            platform=args.platform,
            crawl_type=args.type,
            keyword=args.keyword,
            creator_id=args.creator_id,
            platform_note_id=args.note_id,
            limit=args.limit,
            account=args.account,
        )

        worker = get_crawl_worker()
        results = await worker.execute_crawl(task)

        logger.info(f"采集完成: count={len(results)}")
        return 0

    except Exception as e:
        logger.error(f"采集异常: {e}", exc_info=True)
        return 2

    finally:
        await close_redis()
        await close_db()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
