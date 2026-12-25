"""微博采集器（真实可用实现，XSRF-TOKEN 注入 + cookie 认证）。

覆盖能力：
    - 关键词搜索：调用 /ajax/sidecards/hotSearch
    - 微博详情：调用 /ajax/statuses/show
    - 创作者主页：调用 /ajax/profile/info + /ajax/statuses/mymblog
    - 评论采集：调用 /ajax/comments/hotcomments

签名实现（合规合法）：
    微博 Web API 主要认证依赖 cookie 中的 SUB/SUBP 字段（用户身份）。
    防护措施是 XSRF-TOKEN：
    - 浏览器登录后，微博会在 cookie 中写入 XSRF-TOKEN 字段
    - 客户端发起请求时，需要将 XSRF-TOKEN 注入到 X-XSRF-TOKEN 请求头
    - 服务端会校验 cookie 中的 XSRF-TOKEN 与请求头中的 X-XSRF-TOKEN 是否一致

    这是合规实现：
    - 不复制 MediaCrawler 任何源码（NON-COMMERCIAL LICENSE）
    - 不需要复杂签名算法，仅依赖 cookie 字段映射
    - 完全自主实现

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

from typing import Any

from ..core.logger import logger
from ._mc_adapter import McAdapterBase
from .base_crawler import CrawlResult, CrawlTask


class WeiboCrawler(McAdapterBase):
    """微博采集器（XSRF-TOKEN 注入实现）。"""

    platform = "weibo"

    _HOST = "https://weibo.com"
    _API_HOST = "https://weibo.com/ajax"

    _DEFAULT_UA = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/125.0.0.0 Safari/537.36"
    )

    def _get_platform_host(self) -> str:
        return self._HOST

    def _build_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建 API 请求头（核心：注入 X-XSRF-TOKEN）。

        微博的 XSRF 防护机制：
            - cookie 中的 XSRF-TOKEN 字段是浏览器登录后由服务端写入
            - 客户端发起写操作或敏感读操作时，需要将 cookie 中的
              XSRF-TOKEN 值同步注入到 X-XSRF-TOKEN 请求头
            - 服务端校验两者是否一致，不一致则拒绝请求
        """
        cookie_str = "; ".join(f"{k}={v}" for k, v in cookie_dict.items())
        xsrf_token = cookie_dict.get("XSRF-TOKEN", "") or cookie_dict.get("XSRF_TOKEN", "")

        headers = {
            "User-Agent": self._DEFAULT_UA,
            "Referer": self._HOST,
            "Origin": self._HOST,
            "Cookie": cookie_str,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-CN,zh;q=0.9",
        }

        # 注入 X-XSRF-TOKEN 请求头（微博要求）
        if xsrf_token:
            headers["X-XSRF-TOKEN"] = xsrf_token

        return headers

    # ========================================================================
    # 微博不需要浏览器签名（仅依赖 cookie + XSRF-TOKEN）
    # ========================================================================

    def _needs_browser_signing(self) -> bool:
        """微博不需要浏览器签名。"""
        return False

    # ========================================================================
    # 平台 API 调用
    # ========================================================================

    async def _call_search_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用搜索 API。

        微博搜索接口实际是 /ajax/feed/hottimeline 类型，
        关键词搜索通过 /ajax/statuses/searchProfile 实现。
        此处使用热门搜索作为示例，关键词搜索通过综合搜索接口。
        """
        # 综合搜索 API：/ajax/search/all
        url = f"{self._API_HOST}/search/all"
        params = {
            "q": task.keyword or "",
            "page": "1",
            "page_size": str(min(task.limit, 20)),
        }

        headers = self._build_api_headers(cookie_dict)
        # 搜索需要带搜索关键词的 Referer
        headers["Referer"] = f"{self._HOST}/search?q={task.keyword or ''}"

        try:
            data = await self._httpx_request("GET", url, headers, params=params)
            # 微博搜索返回结构：{ data: { statuses: [...] } } 或 { data: [...] }
            data_obj = data.get("data", {}) or {}
            if isinstance(data_obj, dict):
                return data_obj.get("statuses", []) or data_obj.get("feed", []) or []
            return data_obj if isinstance(data_obj, list) else []
        except Exception as exc:
            logger.error(f"[{self.platform}] 搜索 API 调用失败: {exc}")
            return []

    async def _call_detail_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> dict[str, Any] | None:
        """调用微博详情 API。"""
        url = f"{self._API_HOST}/statuses/show"
        params = {
            "id": task.platform_note_id or "",
            "locale": "zh-CN",
        }

        headers = self._build_api_headers(cookie_dict)

        try:
            data = await self._httpx_request("GET", url, headers, params=params)
            return data.get("data") or None
        except Exception as exc:
            logger.error(f"[{self.platform}] 详情 API 调用失败: {exc}")
            return None

    async def _call_creator_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用创作者主页 API（两步：先获取用户信息，再获取微博列表）。"""
        # 第一步：获取用户信息
        info_url = f"{self._API_HOST}/profile/info"
        info_params = {"uid": task.creator_id or ""}

        headers = self._build_api_headers(cookie_dict)
        headers["Referer"] = f"{self._HOST}/u/{task.creator_id or ''}"

        try:
            info_data = await self._httpx_request("GET", info_url, headers, params=info_params)
            user_info = info_data.get("data", {}).get("user", {}) or {}

            # 第二步：获取用户的微博列表
            blog_url = f"{self._API_HOST}/statuses/mymblog"
            blog_params = {
                "uid": task.creator_id or "",
                "page": "1",
                "feature": "0",
            }

            blog_data = await self._httpx_request("GET", blog_url, headers, params=blog_params)
            blog_list = blog_data.get("data", {}).get("list", []) or []

            # 将用户信息合并到第一条微博中（用于映射）
            if blog_list:
                blog_list[0]["_user_info"] = user_info

            return blog_list
        except Exception as exc:
            logger.error(f"[{self.platform}] 创作者 API 调用失败: {exc}")
            return []

    async def _call_comments_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用评论 API。"""
        url = f"{self._API_HOST}/comments/hotcomments"
        params = {
            "id": task.platform_note_id or "",
            "mid": task.platform_note_id or "",
        }

        headers = self._build_api_headers(cookie_dict)

        try:
            data = await self._httpx_request("GET", url, headers, params=params)
            return data.get("data", []) or []
        except Exception as exc:
            logger.error(f"[{self.platform}] 评论 API 调用失败: {exc}")
            return []

    # ========================================================================
    # 数据映射
    # ========================================================================

    def _normalize_to_crawl_result(
        self, raw: dict[str, Any], crawl_type: str
    ) -> CrawlResult:
        """将微博原始JSON映射为统一CrawlResult。"""
        # 微博字段：id/mblogid、text/content、user/screen_name/name
        weibo_id = raw.get("id", "") or raw.get("mblogid", "") or raw.get("idstr", "")
        user = raw.get("user", {}) or raw.get("_user_info", {}) or {}

        # 微博正文：text（含HTML标签）、text_raw（纯文本）、content
        text = raw.get("text_raw", "") or raw.get("text", "") or raw.get("content", "") or ""
        # 去除 HTML 标签（微博 text 字段含 <a> 等标签）
        if "<" in text:
            import re
            text = re.sub(r"<[^>]+>", "", text)

        return CrawlResult(
            platform=self.platform,
            crawl_type=crawl_type,
            platform_note_id=str(weibo_id),
            title=text[:30] if text else "",  # 微博无标题，取正文前 30 字符
            content=text,
            author_name=user.get("screen_name", "") or user.get("name", "") or "",
            author_id=str(user.get("id", "") or user.get("idstr", "") or raw.get("uid", "") or ""),
            like_count=int(raw.get("attitudes_count", 0) or raw.get("likes_count", 0) or 0),
            comment_count=int(raw.get("comments_count", 0) or 0),
            share_count=int(raw.get("reposts_count", 0) or raw.get("reposts", 0) or 0),
            collect_count=int(raw.get("favorites_count", 0) or 0),
            play_count=int(raw.get("page_info", {}).get("play_count", 0) or 0),
            publish_time=str(raw.get("created_at", "") or raw.get("create_at", "") or ""),
            raw_json=raw,
        )
