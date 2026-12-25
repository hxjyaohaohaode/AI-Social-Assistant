"""Bilibili 采集器（真实可用实现，WBI 纯算法签名）。

覆盖能力：
    - 关键词搜索：调用 /x/web-interface/wbi/search/type
    - 视频详情：调用 /x/web-interface/wbi/view
    - 创作者主页：调用 /x/space/wbi/arc/search
    - 评论采集：调用 /x/v2/reply/wbi/main

签名实现（合规合法 + 公开算法）：
    Bilibili Web API 自 2023-04 起采用 WBI 签名算法。
    WBI 算法是 B 站官方公开的签名算法，文档地址：
    https://github.com/SocialSisterYi/bilibili-API-collect

    算法步骤：
    1. 从 /x/web-interface/nav 获取 img_url 和 sub_url
    2. 提取 img_key 和 sub_key（URL 路径最后一段，去扩展名）
    3. 用固定 mixinKeyEncTab 数组对 img_key+sub_key 重排，取前 32 字符为 mixin_key
    4. 添加 wts（当前时间戳）到参数中
    5. 参数按 key 字典序排序，过滤 !'()* 字符
    6. 计算 w_rid = md5(query + mixin_key)
    7. 将 w_rid 和 wts 加入查询参数

    这是合规实现：
    - WBI 算法是 B 站官方公开文档
    - 不复制 MediaCrawler 任何源码（NON-COMMERCIAL LICENSE）
    - 完全自主实现的 Python 算法

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import hashlib
import time
import urllib.parse
from typing import Any

import httpx

from ..core.logger import logger
from ._mc_adapter import McAdapterBase
from .base_crawler import CrawlResult, CrawlTask


# WBI 签名用的固定重排表（B 站官方公开算法）
# 来源：https://github.com/SocialSisterYi/bilibili-API-collect/blob/master/docs/misc/sign/wbi.md
_MIXIN_KEY_ENC_TAB: tuple[int, ...] = (
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
    27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
    37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
    22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
)

# 需要过滤的字符（B 站 WBI 算法要求）
_FILTER_CHARS: str = "!'()*"


def _get_mixin_key(orig: str) -> str:
    """对 img_key+sub_key 进行重排，取前 32 字符。

    这是 B 站官方公开的 WBI 算法核心步骤。
    """
    return "".join(orig[i] for i in _MIXIN_KEY_ENC_TAB)[:32]


def _enc_wbi(params: dict[str, Any], img_key: str, sub_key: str) -> dict[str, Any]:
    """对请求参数进行 WBI 签名。

    Args:
        params: 原始请求参数
        img_key: 从 nav API 获取的 img_key
        sub_key: 从 nav API 获取的 sub_key

    Returns:
        添加了 w_rid 和 wts 签名字段的参数字典
    """
    mixin_key = _get_mixin_key(img_key + sub_key)
    curr_time = round(time.time())
    params_with_wts = dict(params)
    params_with_wts["wts"] = curr_time

    # 按 key 字典序排序
    params_sorted = dict(sorted(params_with_wts.items()))

    # 过滤特定字符
    query = urllib.parse.urlencode(params_sorted)
    query_filtered = "".join(c for c in query if c not in _FILTER_CHARS)

    # 计算 w_rid
    w_rid = hashlib.md5((query_filtered + mixin_key).encode()).hexdigest()

    params_with_wts["w_rid"] = w_rid
    return params_with_wts


def _extract_key_from_url(url: str) -> str:
    """从 B 站 CDN URL 提取 key（路径最后一段，去扩展名）。

    示例：
        https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png
        -> 7cd084941338484aae1ad9425b84077c
    """
    if not url:
        return ""
    # 取 URL 路径最后一段
    path = urllib.parse.urlparse(url).path
    filename = path.rsplit("/", 1)[-1]
    # 去掉扩展名
    return filename.rsplit(".", 1)[0] if "." in filename else filename


class BilibiliCrawler(McAdapterBase):
    """Bilibili 采集器（WBI 纯算法签名实现）。"""

    platform = "bilibili"

    _HOST = "https://www.bilibili.com"
    _API_HOST = "https://api.bilibili.com"

    _DEFAULT_UA = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/125.0.0.0 Safari/537.36"
    )

    def __init__(self) -> None:
        super().__init__()
        self._img_key: str = ""
        self._sub_key: str = ""
        self._key_fetched_at: float = 0.0
        # WBI keys 有效期约 1 天，缓存 23 小时
        self._key_ttl: float = 23 * 3600

    def _get_platform_host(self) -> str:
        return self._HOST

    def _build_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建 API 请求头。"""
        return {
            "User-Agent": self._DEFAULT_UA,
            "Referer": self._HOST,
            "Cookie": "; ".join(f"{k}={v}" for k, v in cookie_dict.items()),
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-CN,zh;q=0.9",
        }

    # ========================================================================
    # WBI 签名实现（公开算法，不依赖浏览器）
    # ========================================================================

    def _needs_browser_signing(self) -> bool:
        """B 站 WBI 签名是纯算法，不需要浏览器。"""
        return False

    async def _ensure_wbi_keys(self, cookie_dict: dict[str, str]) -> bool:
        """获取 WBI 签名用的 img_key 和 sub_key（带缓存）。

        通过调用 /x/web-interface/nav 接口获取，该接口无需签名。
        """
        # 缓存有效，直接返回
        if self._img_key and self._sub_key and (time.time() - self._key_fetched_at < self._key_ttl):
            return True

        url = f"{self._API_HOST}/x/web-interface/nav"
        headers = self._build_api_headers(cookie_dict)

        try:
            async with httpx.AsyncClient(timeout=15, headers=headers) as client:
                resp = await client.get(url)
                resp.raise_for_status()
                data = resp.json()

            wbi_img = data.get("data", {}).get("wbi_img", {}) or {}
            img_url = wbi_img.get("img_url", "") or ""
            sub_url = wbi_img.get("sub_url", "") or ""

            self._img_key = _extract_key_from_url(img_url)
            self._sub_key = _extract_key_from_url(sub_url)
            self._key_fetched_at = time.time()

            if not self._img_key or not self._sub_key:
                logger.error(
                    f"[{self.platform}] WBI keys 获取失败 img_url={img_url} sub_url={sub_url}"
                )
                return False

            logger.debug(
                f"[{self.platform}] WBI keys 已刷新 img_key={self._img_key[:8]}... "
                f"sub_key={self._sub_key[:8]}..."
            )
            return True
        except Exception as exc:
            logger.error(f"[{self.platform}] 获取 WBI keys 异常: {exc}", exc_info=True)
            return False

    async def _wbi_get(
        self,
        path: str,
        params: dict[str, Any],
        cookie_dict: dict[str, str],
    ) -> dict[str, Any]:
        """带 WBI 签名的 GET 请求。"""
        if not await self._ensure_wbi_keys(cookie_dict):
            logger.warning(f"[{self.platform}] WBI keys 不可用，请求可能失败")
            return {}

        signed_params = _enc_wbi(params, self._img_key, self._sub_key)
        url = f"{self._API_HOST}{path}"
        headers = self._build_api_headers(cookie_dict)

        try:
            async with httpx.AsyncClient(timeout=30, headers=headers) as client:
                resp = await client.get(url, params=signed_params)
                resp.raise_for_status()
                return resp.json()
        except Exception as exc:
            logger.error(f"[{self.platform}] WBI 请求失败 path={path}: {exc}")
            return {}

    # ========================================================================
    # 平台 API 调用（带 WBI 签名）
    # ========================================================================

    async def _call_search_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用搜索 API。"""
        params = {
            "search_type": "video",
            "keyword": task.keyword or "",
            "page": 1,
            "page_size": min(task.limit, 30),  # B 站单页上限 50，保守取 30
            "order": "pubdate",  # 按发布时间排序
            "order_avoided": 0,
        }

        data = await self._wbi_get("/x/web-interface/wbi/search/type", params, cookie_dict)

        result = data.get("data", {}) or {}
        return result.get("result", []) or []

    async def _call_detail_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> dict[str, Any] | None:
        """调用视频详情 API。"""
        params = {
            "bvid": task.platform_note_id or "",
            "aid": "",
        }

        data = await self._wbi_get("/x/web-interface/wbi/view", params, cookie_dict)

        return data.get("data") or None

    async def _call_creator_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用创作者主页 API。"""
        params = {
            "mid": task.creator_id or "",
            "pn": 1,
            "ps": min(task.limit, 30),
            "order": "pubdate",
        }

        data = await self._wbi_get("/x/space/wbi/arc/search", params, cookie_dict)

        result = data.get("data", {}) or {}
        list_v2 = result.get("list", {}) or {}
        return list_v2.get("vlist", []) or []

    async def _call_comments_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用评论 API。"""
        params = {
            "oid": task.platform_note_id or "",
            "type": 1,  # 1=视频
            "mode": 3,  # 3=按热度排序
            "pn": 1,
            "ps": min(task.limit, 30),
        }

        data = await self._wbi_get("/x/v2/reply/wbi/main", params, cookie_dict)

        result = data.get("data", {}) or {}
        replies = result.get("replies", []) or []
        return replies

    # ========================================================================
    # 数据映射
    # ========================================================================

    def _normalize_to_crawl_result(
        self, raw: dict[str, Any], crawl_type: str
    ) -> CrawlResult:
        """将 B 站原始JSON映射为统一CrawlResult。"""
        bvid = raw.get("bvid", "") or raw.get("bvid_v2", "") or ""
        aid = raw.get("aid", 0) or 0
        owner = raw.get("owner", {}) or raw.get("author", {}) or {}
        stat = raw.get("stat", {}) or {}

        # 创作者主页列表的字段名不同
        author_name = owner.get("name", "") or raw.get("author", "") or ""
        author_id = str(owner.get("mid", "") or raw.get("mid", "") or raw.get("author_id", "") or "")

        title = raw.get("title", "") or ""
        # B 站搜索结果标题带 <em class="keyword"> 高亮标签，需要去除
        if "<em" in title:
            import re
            title = re.sub(r"<[^>]+>", "", title)

        return CrawlResult(
            platform=self.platform,
            crawl_type=crawl_type,
            platform_note_id=str(bvid or aid),
            title=title,
            content=raw.get("description", "") or raw.get("desc", "") or "",
            author_name=author_name,
            author_id=author_id,
            like_count=int(stat.get("like", 0) or raw.get("like", 0) or 0),
            comment_count=int(stat.get("reply", 0) or raw.get("video_review", 0) or 0),
            share_count=int(stat.get("share", 0) or 0),
            collect_count=int(stat.get("favorite", 0) or 0),
            play_count=int(stat.get("view", 0) or raw.get("play", 0) or 0),
            publish_time=str(raw.get("pubdate", "") or raw.get("created", "") or ""),
            raw_json=raw,
        )
