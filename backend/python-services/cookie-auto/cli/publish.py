"""CLI 发布入口（主项目 child_process.spawn 调用）。

用法：
    python -m cli.publish --platform douyin --account user1 \
        --file /path/to/video.mp4 --title "标题" --tags "tag1,tag2"
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import uuid

from core import close_db, close_redis, init_db, logger
from uploaders.base_uploader import PublishTask
from workers.publish_worker import get_publish_worker


async def main() -> int:
    parser = argparse.ArgumentParser(description="Cookie 自动化发布")
    parser.add_argument("--platform", required=True, help="平台名")
    parser.add_argument("--account", required=True, help="账号名")
    parser.add_argument("--file", required=True, help="视频文件路径")
    parser.add_argument("--title", required=True, help="标题")
    parser.add_argument("--tags", default="", help="标签（逗号分隔）")
    parser.add_argument("--scheduled-at", default=None, help="定时发布时间 ISO 8601")
    parser.add_argument("--group-id", default=None, help="矩阵分组 ID")

    args = parser.parse_args()

    # 初始化
    await init_db()
    from core.redis_client import get_redis
    await get_redis()

    try:
        task = PublishTask(
            task_id=str(uuid.uuid4()),
            platform=args.platform,
            account=args.account,
            video_path=args.file,
            title=args.title,
            tags=[t.strip() for t in args.tags.split(",") if t.strip()] if args.tags else None,
            scheduled_at=args.scheduled_at,
            group_id=args.group_id,
        )

        worker = get_publish_worker()
        result = await worker.execute_publish(task)

        logger.info(
            f"发布结果: success={result.success} "
            f"platform_content_id={result.platform_content_id} "
            f"error={result.error_message}"
        )

        return 0 if result.success else 1

    except Exception as e:
        logger.error(f"发布异常: {e}", exc_info=True)
        return 2

    finally:
        await close_redis()
        await close_db()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
