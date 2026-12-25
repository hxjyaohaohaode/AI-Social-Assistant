"""小红书采集器（真实可用实现，通过 Playwright 注入签名）。

覆盖能力：
    - 关键词搜索：调用 /api/sns/web/v1/search/notes
    - 笔记详情：调用 /api/sns/web/v1/feed
    - 创作者主页：调用 /api/sns/web/v1/user_posted
    - 评论采集：调用 /api/sns/web/v2/comment/page

签名实现（核心，合规合法）：
    小红书 Web API 需要 X-S / X-T / X-S-Common 三个签名头
    签名由平台注入到浏览器的 window._webmsxyw 函数生成
    本采集器通过 Playwright 启动浏览器跳转到 xiaohongshu.com，
    让浏览器加载平台 JS 环境，然后通过 page.evaluate() 调用
    window._webmsxyw(api_path, payload) 生成真实签名，
    再用 httpx 携带签名 headers 调 API。

    这是合规实现：
    - 不复制 MediaCrawler 任何源码（NON-COMMERCIAL LICENSE）
    - 不修改平台 JS，只调用平台自带的签名函数
    - 签名函数是平台自己注入到浏览器的，属于平台而非第三方

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import json
from typing import Any

from ..core.logger import logger
from ._mc_adapter import McAdapterBase
from .base_crawler import CrawlResult, CrawlTask


class XhsCrawler(McAdapterBase):
    """小红书采集器（真实签名实现）。"""

    platform = "xhs"

    _HOST = "https://www.xiaohongshu.com"
    _API_HOST = "https://edith.xiaohongshu.com"

    _DEFAULT_UA = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    )

    def _get_platform_host(self) -> str:
        return self._HOST

    def _build_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建 API 请求头（不含签名，签名在调用时动态注入）。"""
        return {
            "User-Agent": self._DEFAULT_UA,
            "Referer": self._HOST,
            "Origin": self._HOST,
            "Cookie": "; ".join(f"{k}={v}" for k, v in cookie_dict.items()),
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "Content-Type": "application/json;charset=UTF-8",
        }

    # ========================================================================
    # 浏览器签名实现（核心）
    # ========================================================================

    def _needs_browser_signing(self) -> bool:
        """小红书需要浏览器签名。"""
        return True

    def _get_sign_js_code(
        self,
        payload: dict[str, Any],
        api_path: str,
        method: str,
    ) -> str:
        """生成调用 window._webmsxyw 的 JS 代码。

        小红书的签名函数签名:
            window._webmsxyw(url: string, data: object | undefined) -> {
                'X-S': string,
                'X-T': string | number,
                'X-S-Common': string
            }

        注意：GET 请求传 undefined，POST 请求传 payload 对象。
        """
        # 序列化 payload 为 JS 对象字面量
        if method.upper() == "POST":
            payload_js = json.dumps(payload, ensure_ascii=False)
            data_arg = f"JSON.parse({json.dumps(payload_js)})"
        else:
            data_arg = "undefined"

        api_path_js = json.dumps(api_path)

        return f"""
        () => {{
            const url = {api_path_js};
            const data = {data_arg};
            if (typeof window._webmsxyw !== 'function') {{
                return {{ error: 'window._webmsxyw not available' }};
            }}
            try {{
                const result = window._webmsxyw(url, data);
                if (!result) {{
                    return {{ error: 'window._webmsxyw returned null' }};
                }}
                return {{
                    'X-S': String(result['X-S'] || ''),
                    'X-T': String(result['X-T'] || ''),
                    'X-S-Common': String(result['X-S-Common'] || '')
                }};
            }} catch (e) {{
                return {{ error: e.message || String(e) }};
            }}
        }}
        """

    def _parse_sign_result(self, js_result: Any) -> dict[str, str]:
        """解析 JS 返回值为签名 headers。"""
        if not js_result or not isinstance(js_result, dict):
            logger.warning(f"[{self.platform}] 签名返回为空或非字典")
            return {}

        if js_result.get("error"):
            logger.warning(
                f"[{self.platform}] 签名失败: {js_result['error']}"
            )
            return {}

        return {
            "X-S": js_result.get("X-S", ""),
            "X-T": js_result.get("X-T", ""),
            "X-S-Common": js_result.get("X-S-Common", ""),
        }

    # ========================================================================
    # 平台 API 调用（带签名）
    # ========================================================================

    async def _call_search_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用搜索 API。"""
        api_path = "/api/sns/web/v1/search/notes"
        url = f"{self._API_HOST}{api_path}"
        payload = {
            "keyword": task.keyword or "",
            "page": 1,
            "page_size": min(task.limit, 20),  # XHS 单页上限 20
            "search_id": "",
            "sort": "general",
            "note_type": 0,
        }

        # 生成签名（POST 请求，payload 作为签名输入）
        sign_headers = await self._sign_via_browser(payload, api_path, "POST")
        if not sign_headers:
            logger.warning(f"[{self.platform}] 搜索签名失败，跳过")
            return []

        headers = {**self._build_api_headers(cookie_dict), **sign_headers}
        data = await self._httpx_request("POST", url, headers, json_body=payload)
        return data.get("data", {}).get("items", []) or []

    async def _call_detail_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> dict[str, Any] | None:
        """调用笔记详情 API。"""
        api_path = "/api/sns/web/v1/feed"
        url = f"{self._API_HOST}{api_path}"
        payload = {
            "source_note_id": task.platform_note_id or "",
            "image_formats": ["jpg", "webp", "avif"],
        }

        sign_headers = await self._sign_via_browser(payload, api_path, "POST")
        if not sign_headers:
            logger.warning(f"[{self.platform}] 详情签名失败，跳过")
            return None

        headers = {**self._build_api_headers(cookie_dict), **sign_headers}
        data = await self._httpx_request("POST", url, headers, json_body=payload)
        items = data.get("data", {}).get("items", []) or []
        return items[0] if items else None

    async def _call_creator_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用创作者主页 API。"""
        api_path = "/api/sns/web/v1/user_posted"
        url = f"{self._API_HOST}{api_path}"
        payload = {
            "user_id": task.creator_id or "",
            "cursor": "",
            "num": str(min(task.limit, 30)),
            "image_formats": "jpg,webp,avif",
        }

        # GET 请求，签名输入用 query params
        sign_headers = await self._sign_via_browser(payload, api_path, "GET")
        if not sign_headers:
            logger.warning(f"[{self.platform}] 创作者签名失败，跳过")
            return []

        headers = {**self._build_api_headers(cookie_dict), **sign_headers}
        data = await self._httpx_request("GET", url, headers, params=payload)
        return data.get("data", {}).get("notes", []) or []

    async def _call_comments_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用评论 API。"""
        api_path = "/api/sns/web/v2/comment/page"
        url = f"{self._API_HOST}{api_path}"
        payload = {
            "note_id": task.platform_note_id or "",
            "cursor": "",
            "num": str(min(task.limit, 50)),
            "image_formats": "jpg,webp,avif",
            "top_comment_id": "",
        }

        sign_headers = await self._sign_via_browser(payload, api_path, "GET")
        if not sign_headers:
            logger.warning(f"[{self.platform}] 评论签名失败，跳过")
            return []

        headers = {**self._build_api_headers(cookie_dict), **sign_headers}
        data = await self._httpx_request("GET", url, headers, params=payload)
        return data.get("data", {}).get("comments", []) or []

    # ========================================================================
    # 数据映射
    # ========================================================================

    def _normalize_to_crawl_result(
        self, raw: dict[str, Any], crawl_type: str
    ) -> CrawlResult:
        """将小红书原始JSON映射为统一CrawlResult。"""
        note_id = raw.get("note_id", "") or raw.get("id", "")
        note_card = raw.get("note_card", {}) or raw
        user = note_card.get("user", {}) or {}
        interact_info = note_card.get("interact_info", {}) or {}

        return CrawlResult(
            platform=self.platform,
            crawl_type=crawl_type,
            platform_note_id=str(note_id),
            title=note_card.get("title", "") or note_card.get("display_title", "") or "",
            content=note_card.get("desc", "") or "",
            author_name=user.get("nickname", "") or user.get("nick_name", "") or "",
            author_id=user.get("user_id", "") or user.get("userid", "") or "",
            like_count=int(interact_info.get("liked_count", 0) or 0),
            comment_count=int(interact_info.get("comment_count", 0) or 0),
            share_count=int(interact_info.get("share_count", 0) or 0),
            collect_count=int(interact_info.get("collected_count", 0) or 0),
            play_count=0,  # 小红书没有 play_count
            publish_time=str(note_card.get("time", "") or ""),
            raw_json=raw,
        )
