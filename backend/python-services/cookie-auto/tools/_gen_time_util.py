"""临时生成器：写入 time_util.py。运行后可删除。"""
import os, io

TARGET = os.path.join(os.path.dirname(__file__), "time_util.py")

CONTENT = '''"""时间工具模块。

信息时效: 截至 2026-07-28

设计意图：
- 统一封装时间戳、ISO 8601、格式化、解析、周范围、人性化时长等常用操作
- 全部使用 timezone-aware datetime，避免 naive datetime 混用导致的时区歧义
- 默认时区取自 STATIC_CONFIG.timezone（Asia/Shanghai），保证与主项目一致
- 所有解析函数对异常输入抛出可追踪异常，绝不静默吞错
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from ..core.logger import logger
from ..core.config import STATIC_CONFIG

# 子系统时区对象：从配置字符串构造。若配置非法则回退到 UTC，避免启动崩溃。
try:
    _TZ = timezone(timedelta(hours=8)) if "Asia/Shanghai" in STATIC_CONFIG.timezone else timezone.utc
except Exception as exc:  # pragma: no cover - 配置异常时兜底
    logger.warning(f"time_util 时区配置解析失败，回退 UTC: {exc}")
    _TZ = timezone.utc


def now_timestamp() -> int:
    """返回当前 Unix 时间戳（秒，整数）。

    设计意图：统一秒级时间戳入口，避免各处重复调用 int(time.time())。
    """
    return int(datetime.now(timezone.utc).timestamp())


def now_timestamp_ms() -> int:
    """返回当前 Unix 时间戳（毫秒，整数）。

    设计意图：社交平台 API（如抖音）常用毫秒时间戳，统一入口避免单位混淆。
    """
    return int(datetime.now(timezone.utc).timestamp() * 1000)


def now_iso() -> str:
    """返回当前 ISO 8601 时间字符串（带时区偏移）。

    设计意图：审计日志与数据库存储统一使用 ISO 8601，保证可排序、可解析。
    """
    return datetime.now(_TZ).isoformat(timespec="seconds")


def format_datetime(dt: datetime, fmt: str = "%Y-%m-%d %H:%M:%S") -> str:
    """格式化 datetime 为字符串。

    设计意图：集中格式化逻辑，若 dt 为 naive datetime 自动附加子系统时区。
    """
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=_TZ)
        logger.debug("format_datetime 收到 naive datetime，已附加子系统时区")
    return dt.strftime(fmt)


def parse_datetime(s: str, fmt: Optional[str] = None) -> datetime:
    """解析时间字符串为 datetime。

    Args:
        s: 时间字符串
        fmt: 可选格式；为 None 时依次尝试 ISO 8601 与常用格式

    设计意图：多格式兜底解析，解析失败抛出 ValueError 而非返回 None，
    让调用方显式处理异常，避免空值传播。
    """
    if not s:
        raise ValueError("parse_datetime 入参为空")
    if fmt:
        return datetime.strptime(s, fmt)
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        pass
    for candidate in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d", "%Y/%m/%d %H:%M:%S"):
        try:
            return datetime.strptime(s, candidate)
        except ValueError:
            continue
    logger.error(f"parse_datetime 无法解析时间字符串: {s}")
    raise ValueError(f"无法解析的时间字符串: {s}")


def timestamp_to_datetime(ts: int) -> datetime:
    """时间戳转 timezone-aware datetime。

    设计意图：自动判断秒/毫秒级时间戳（以 10 位为界），统一返回带时区的 datetime。
    """
    if ts > 10_000_000_000:  # 毫秒级
        ts_sec = ts / 1000
    else:
        ts_sec = ts
    return datetime.fromtimestamp(ts_sec, tz=_TZ)


def get_week_range(dt: datetime) -> tuple[datetime, datetime]:
    """获取 dt 所在自然周的起止时间（周一 00:00 到周日 23:59:59）。

    设计意图：运营报表按自然周统计，统一周起止边界，避免各处重复计算。
    """
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=_TZ)
    start = (dt - timedelta(days=dt.weekday())).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    end = start + timedelta(days=7) - timedelta(seconds=1)
    return start, end


def humanize_duration(seconds: int) -> str:
    """将秒数人性化为中文时长描述（如 "2小时3分钟"）。

    设计意图：运营界面展示任务耗时、会话时长等，避免裸秒数不直观。
    负数或零值统一返回 "0秒"。
    """
    if seconds <= 0:
        return "0秒"
    days, rem = divmod(seconds, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, secs = divmod(rem, 60)
    parts: list[str] = []
    if days:
        parts.append(f"{days}天")
    if hours:
        parts.append(f"{hours}小时")
    if minutes:
        parts.append(f"{minutes}分钟")
    if secs and not days:  # 不足 1 天时才显示秒，避免过长
        parts.append(f"{secs}秒")
    if not parts:
        return "0秒"
    return "".join(parts)


__all__ = [
    "now_timestamp",
    "now_timestamp_ms",
    "now_iso",
    "format_datetime",
    "parse_datetime",
    "timestamp_to_datetime",
    "get_week_range",
    "humanize_duration",
]
'''

with io.open(TARGET, "w", encoding="utf-8", newline="\n") as f:
    f.write(CONTENT)
print(f"OK {len(CONTENT)} bytes -> {TARGET}")
