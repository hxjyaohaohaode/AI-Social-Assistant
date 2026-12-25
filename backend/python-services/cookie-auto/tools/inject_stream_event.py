"""以 Python ioredis 等价方式注入合法 JSON 事件（验证 消费者→receiver→DB 全链）。"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


async def main() -> None:
    import api.main  # noqa: F401

    from cookie_auto.core.redis_client import get_redis

    r = await get_redis()
    eid = await r.xadd(
        "cookie-auto:events:webhook",
        {
            "type": "publish_success",
            "data": (
                '{"task_id":"e2e-clean-final","platform":"douyin",'
                '"account":"douyin_official","success":true,'
                '"platform_content_id":"e2e_pc_final","duration_ms":2000}'
            ),
            "timestamp": "2026-08-26T05:50:00Z",
        },
    )
    print(f"XADD -> {eid}")


asyncio.run(main())
