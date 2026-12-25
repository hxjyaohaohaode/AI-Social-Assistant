"""CLI Cookie 检测入口。

用法：
    python -m cli.cookie_check --platform douyin --account user1
    python -m cli.cookie_check --all
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from core import close_db, close_redis, init_db, logger
from workers.cookie_health_worker import get_cookie_health_worker


async def main() -> int:
    parser = argparse.ArgumentParser(description="Cookie 健康检测")
    parser.add_argument("--platform", default=None, help="平台名（不填则全量检测）")
    parser.add_argument("--account", default=None, help="账号名")
    parser.add_argument("--all", action="store_true", help="全量检测")

    args = parser.parse_args()

    await init_db()
    from core.redis_client import get_redis
    await get_redis()

    try:
        worker = get_cookie_health_worker()

        if args.all:
            report = await worker.daily_full_check()
            logger.info(f"全量检测报告: {report}")
        elif args.platform:
            report = await worker.check_platform_health(args.platform)
            logger.info(f"平台健康度: {report}")
        else:
            parser.print_help()
            return 1

        return 0

    except Exception as e:
        logger.error(f"Cookie 检测异常: {e}", exc_info=True)
        return 2

    finally:
        await close_redis()
        await close_db()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
