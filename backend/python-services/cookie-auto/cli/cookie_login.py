"""CLI Cookie 登录入口（生成二维码）。

用法：
    python -m cli.cookie_login --platform douyin --account user1
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from core import close_db, close_redis, init_db, logger
from uploaders.cookie_pool import get_cookie_pool


async def main() -> int:
    parser = argparse.ArgumentParser(description="Cookie 登录生成二维码")
    parser.add_argument("--platform", required=True, help="平台名")
    parser.add_argument("--account", required=True, help="账号名")

    args = parser.parse_args()

    await init_db()
    from core.redis_client import get_redis
    await get_redis()

    try:
        cookie_pool = get_cookie_pool()
        qr_code = await cookie_pool.refresh_cookie(args.platform, args.account)

        if qr_code:
            logger.info(f"二维码已生成: platform={args.platform} account={args.account}")
            # 输出到 stdout 供主项目读取
            print(qr_code)
            return 0
        else:
            logger.warning(f"二维码生成失败: platform={args.platform}")
            return 1

    except Exception as e:
        logger.error(f"Cookie 登录异常: {e}", exc_info=True)
        return 2

    finally:
        await close_redis()
        await close_db()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
