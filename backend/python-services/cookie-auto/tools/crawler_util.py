"""爬虫通用工具模块。

信息时效: 截至 2026-07-28

设计意图：
- 汇总爬虫常用原子操作：随机休眠、UA 轮换、时间戳格式化、脱敏、下载等
- 脱敏函数遵循《个人信息保护法》最小化原则，仅保留校验所需位数
- 下载采用流式写入，避免大文件一次性载入内存
- 所有函数对异常输入返回安全默认值，绝不抛出阻断流程的异常
"""

from __future__ import annotations

import asyncio
import json
import random
from typing import Any, Optional

import httpx

from ..core.logger import logger
from .time_util import timestamp_to_datetime, format_datetime

# ----------------------------------------------------------------------------
# 内置 User-Agent 池：覆盖主流桌面与移动端浏览器，轮换使用降低风控识别
# 列表刻意保持多样性（Chrome/Edge/Firefox/Safari × Win/Mac/iOS/Android）
# ----------------------------------------------------------------------------
_USER_AGENTS: list[str] = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36 Edg/123.0.0.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.4; rv:125.0) Gecko/20100101 Firefox/125.0",
    "Mozilla/5.0 (Windows NT 10.0; rv:125.0) Gecko/20100101 Firefox/125.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 13.6; rv:124.0) Gecko/20100101 Firefox/124.0",
    "Mozilla/5.0 (Windows NT 10.0; rv:124.0) Gecko/20100101 Firefox/124.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.3 Safari/605.1.15",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.3 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 14; SM-S928U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:123.0) Gecko/20100101 Firefox/123.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
]


async def random_sleep(min_sec: float = 1.0, max_sec: float = 3.0) -> None:
    """随机休眠，模拟人类操作节奏，降低被风控判定为机器人的概率。"""
    delay = random.uniform(min_sec, max_sec)
    await asyncio.sleep(delay)


def get_user_agent() -> str:
    """随机返回一个 User-Agent，配合请求头轮换使用。"""
    return random.choice(_USER_AGENTS)


def format_timestamp(ts: int, fmt: str = "%Y-%m-%d %H:%M:%S") -> str:
    """格式化时间戳为字符串，自动识别秒/毫秒级。"""
    try:
        return format_datetime(timestamp_to_datetime(ts), fmt)
    except Exception as exc:
        logger.warning(f"format_timestamp 解析失败 ts={ts}: {exc}")
        return ""


def parse_int(s: str, default: int = 0) -> int:
    """安全解析整数，失败返回 default。兼容带逗号/空格的字符串。"""
    try:
        return int(str(s).replace(",", "").strip())
    except (ValueError, TypeError):
        return default


def mask_phone(phone: str) -> str:
    """手机号脱敏：保留前 3 后 4，中间 4 位用 * 替换。"""
    if not phone or len(phone) < 7:
        return phone or ""
    return phone[:3] + "****" + phone[-4:]


def mask_id_card(id_card: str) -> str:
    """身份证号脱敏：保留前 6 后 4，中间用 * 替换。"""
    if not id_card or len(id_card) < 10:
        return id_card or ""
    masked_len = len(id_card) - 10
    return id_card[:6] + "*" * masked_len + id_card[-4:]


async def download_file(url: str, save_path: str, timeout: int = 30) -> bool:
    """流式下载文件到本地。

    设计意图：使用 httpx 流式响应逐块写入磁盘，避免大文件占满内存。
    返回布尔值表示成功与否，调用方据此决定后续流程。
    """
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            async with client.stream("GET", url) as resp:
                resp.raise_for_status()
                with open(save_path, "wb") as f:
                    async for chunk in resp.aiter_bytes(chunk_size=8192):
                        f.write(chunk)
        logger.info(f"下载完成: {url} -> {save_path}")
        return True
    except Exception as exc:
        logger.error(f"下载失败 {url}: {exc}")
        return False


def safe_json_parse(s: str, default: Any = None) -> Any:
    """安全 JSON 解析，失败返回 default 而非抛异常。"""
    try:
        return json.loads(s)
    except (json.JSONDecodeError, TypeError) as exc:
        logger.debug(f"safe_json_parse 解析失败: {exc}")
        return default


__all__ = [
    "random_sleep",
    "get_user_agent",
    "format_timestamp",
    "parse_int",
    "mask_phone",
    "mask_id_card",
    "download_file",
    "safe_json_parse",
]