"""验证 NestJS bindCookie → Python 池贯通：解密 cookies 表数据并检查标记。"""
import asyncio
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

_ns = types.ModuleType("cookie_auto")
_ns.__path__ = [str(ROOT)]
sys.modules.setdefault("cookie_auto", _ns)


async def main() -> None:
    from cookie_auto.core.crypto import decrypt_cookie_json_or_passthrough
    from cookie_auto.core.db import get_session, init_db
    from sqlalchemy import text

    await init_db()
    async with get_session() as s:
        row = (
            await s.execute(
                text("SELECT cookie_json FROM cookies WHERE account_name = 'douyin_official'")
            )
        ).scalar()
    plain = decrypt_cookie_json_or_passthrough(row)
    if "e2e_from_bindcookie_9527" in plain:
        print("DECRYPT OK: bindCookie 数据经 Python 池解密可见（账号管理→发布轨 贯通实证）")
    else:
        print(f"MISMATCH: {plain[:100]}")


asyncio.run(main())
