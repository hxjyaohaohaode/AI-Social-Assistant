"""CLI 数据校准入口（主项目 child_process.spawn 调用）。

用法：
    python -m cli.calibrate
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from core import close_db, close_redis, init_db, logger
from workers.calibrate_worker import get_calibrate_worker


async def main() -> int:
    parser = argparse.ArgumentParser(description="Cookie 自动化数据校准")
    parser.parse_args()

    await init_db()
    from core.redis_client import get_redis
    await get_redis()

    try:
        worker = get_calibrate_worker()
        count = await worker.run_calibration_cycle()
        logger.info(f"数据校准完成: 处理 {count} 条记录")
        return 0

    except Exception as e:
        logger.error(f"校准异常: {e}", exc_info=True)
        return 2

    finally:
        await close_redis()
        await close_db()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
