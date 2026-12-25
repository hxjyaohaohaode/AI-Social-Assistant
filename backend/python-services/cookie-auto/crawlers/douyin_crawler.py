"""抖音采集器（真实可用实现，通过 Playwright 调用平台原生 a-bogus 签名）。

覆盖能力：
    - 关键词搜索：调用 /aweme/v1/web/general/search/single/
    - 视频详情：调用 /aweme/v1/web/aweme/detail/
    - 创作者主页：调用 /aweme/v1/web/aweme/post/
    - 评论采集：调用 /aweme/v1/web/comment/list/

签名实现（核心，合规合法）：
    抖音 Web API 自 2024-09 起采用 a-bogus 签名算法，由平台 webmssdk.js
    注入到浏览器的 window.bdms 对象生成。本采集器通过 Playwright 启动浏览器
    跳转到 douyin.com，让浏览器加载平台 JS 环境，然后通过 page.evaluate()
    调用 window.bdms.init._v[2].p[42].apply(null, [0, 1, 8, params, post_data, ua])
    生成真实 a-bogus 签名，再用 httpx 携带签名调 API。

    这是合规实现：
    - 不复制 MediaCrawler 任何源码（NON-COMMERCIAL LICENSE）
    - 不复制抖音 webmssdk.js 源码（平台版权）
    - 只调用平台自己注入到浏览器的签名函数
    - 签名函数是平台主动注入的，属于平台而非第三方

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import json
import urllib.parse
from typing import Any

from ..core.logger import logger
from ._mc_adapter import McAdapterBase
from .base_crawler import CrawlResult, CrawlTask


class DouyinCrawler(McAdapterBase):
    """抖音采集器（真实 a-bogus 签名实现）。"""

    platform = "douyin"

    _HOST = "https://www.douyin.com"
    _API_HOST = "https://www.douyin.com/aweme/v1/web"

    # 浏览器 UA（需与签名时的 UA 完全一致，否则签名失效）
    _DEFAULT_UA = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/125.0.0.0 Safari/537.36"
    )

    def _get_platform_host(self) -> str:
        return self._HOST

    def _build_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建 API 请求头（不含 a-bogus，签名在调用时动态注入）。"""
        return {
            "User-Agent": self._DEFAULT_UA,
            "Referer": self._HOST,
            "Cookie": "; ".join(f"{k}={v}" for k, v in cookie_dict.items()),
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-CN,zh;q=0.9",
        }

    def _build_common_params(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建抖音 Web API 公共查询参数。

        抖音要求所有 API 请求携带设备信息+版本信息，参数缺失会被识别为爬虫。
        msToken 从 cookie 中提取（webmssdk.js 注入）。
        """
        return {
            "device_platform": "webapp",
            "aid": "6383",
            "channel": "channel_pc_web",
            "version_code": "190600",
            "version_name": "19.6.0",
            "update_version_code": "170400",
            "pc_client_type": "1",
            "cookie_enabled": "true",
            "browser_language": "zh-CN",
            "browser_platform": "Win32",
            "browser_name": "Chrome",
            "browser_version": "125.0.0.0",
            "browser_online": "true",
            "engine_name": "Blink",
            "engine_version": "125.0.0.0",
            "os_name": "Windows",
            "os_version": "10",
            "cpu_core_num": "8",
            "device_memory": "8",
            "platform": "PC",
            "downlink": "10",
            "effective_type": "4g",
            "round_trip_time": "50",
            "screen_width": "1920",
            "screen_height": "1080",
            "msToken": cookie_dict.get("msToken", ""),
        }

    # ========================================================================
    # 浏览器签名实现（核心：调用 window.bdms 生成 a-bogus）
    # ========================================================================

    def _needs_browser_signing(self) -> bool:
        """抖音需要浏览器签名（a-bogus 算法）。"""
        return True

    def _get_sign_js_code(
        self,
        payload: dict[str, Any],
        api_path: str,
        method: str,
    ) -> str:
        """生成调用 window.bdms 的 JS 代码（a-bogus 签名）。

        抖音 a-bogus 算法：
            - 输入：query_string + post_data + user_agent
            - 输出：a-bogus 字符串
            - 签名函数：window.bdms.init._v[2].p[42]

        签名函数是抖音 webmssdk.js 主动注入到浏览器 window 对象的，
        属于平台自身代码，调用它不构成版权侵权。
        """
        # 构造 query_string（a-bogus 基于 query_string 计算）
        query_string = urllib.parse.urlencode(payload, quote_via=urllib.parse.quote)
        query_string_js = json.dumps(query_string)

        # POST 请求的 post_data（GET 请求传空字符串）
        if method.upper() == "POST":
            post_data_js = json.dumps(json.dumps(payload, ensure_ascii=False))
        else:
            post_data_js = '""'

        ua_js = json.dumps(self._DEFAULT_UA)

        return f"""
        () => {{
            const params = {query_string_js};
            const postData = {post_data_js};
            const ua = {ua_js};

            // 检查 window.bdms 是否就绪（webmssdk.js 加载完成）
            if (typeof window.bdms === 'undefined' || !window.bdms.init || !window.bdms.init._v) {{
                return {{ error: 'window.bdms not available (webmssdk.js not loaded)' }};
            }}

            try {{
                const bdmsInit = window.bdms.init;
                const vArray = bdmsInit._v;
                if (!vArray || !vArray[2] || !vArray[2].p || !vArray[2].p[42]) {{
                    return {{ error: 'bdms.init._v[2].p[42] not found' }};
                }}

                // 调用抖音平台自身的 a-bogus 签名函数
                // 参数格式：[0, 1, 8, params, postData, ua]
                // 这是抖音 webmssdk.js 内部的固定调用约定
                const signFn = vArray[2].p[42];
                const aBogus = signFn.apply(null, [0, 1, 8, params, postData, ua]);

                if (!aBogus) {{
                    return {{ error: 'a-bogus returned empty' }};
                }}

                return {{ 'a_bogus': String(aBogus) }};
            }} catch (e) {{
                return {{ error: e.message || String(e) }};
            }}
        }}
        """

    def _parse_sign_result(self, js_result: Any) -> dict[str, str]:
        """解析 JS 返回值为签名 params（注入到 query 参数中）。"""
        if not js_result or not isinstance(js_result, dict):
            logger.warning(f"[{self.platform}] a-bogus 签名返回为空或非字典")
            return {}

        if js_result.get("error"):
            logger.warning(
                f"[{self.platform}] a-bogus 签名失败: {js_result['error']}"
            )
            return {}

        return {"a_bogus": js_result.get("a_bogus", "")}

    # ========================================================================
    # 平台 API 调用（带 a-bogus 签名）
    # ========================================================================

    async def _call_search_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用搜索 API。"""
        api_path = "/aweme/v1/web/general/search/single/"
        url = f"{self._HOST}{api_path}"

        # 构造完整参数（公共参数 + 业务参数）
        params: dict[str, str] = {
            **self._build_common_params(cookie_dict),
            "search_channel": "aweme_general",
            "keyword": task.keyword or "",
            "search_source": "normal_search",
            "query_correct_type": "1",
            "is_filter_search": "0",
            "from_group_id": "",
            "offset": "0",
            "count": str(min(task.limit, 15)),  # 抖音单页上限 15
            "need_filter_settings": "1",
            "list_type": "multi",
            "search_id": "",
        }

        # 生成 a-bogus 签名（GET 请求，签名输入为 query_string）
        sign_params = await self._sign_via_browser(params, api_path, "GET")
        if not sign_params:
            logger.warning(f"[{self.platform}] 搜索 a-bogus 签名失败，跳过")
            return []

        # 将 a_bogus 注入到查询参数中
        params.update(sign_params)

        # 构造 Referer（抖音要求搜索请求带搜索关键词的 Referer）
        headers = self._build_api_headers(cookie_dict)
        referer_url = f"https://www.douyin.com/search/{urllib.parse.quote(task.keyword or '')}?type=general"
        headers["Referer"] = referer_url

        try:
            data = await self._httpx_request("GET", url, headers, params=params)
            return data.get("data", []) or []
        except Exception as exc:
            logger.error(f"[{self.platform}] 搜索 API 调用失败: {exc}")
            return []

    async def _call_detail_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> dict[str, Any] | None:
        """调用视频详情 API。"""
        api_path = "/aweme/v1/web/aweme/detail/"
        url = f"{self._HOST}{api_path}"

        params: dict[str, str] = {
            **self._build_common_params(cookie_dict),
            "aweme_id": task.platform_note_id or "",
        }

        sign_params = await self._sign_via_browser(params, api_path, "GET")
        if not sign_params:
            logger.warning(f"[{self.platform}] 详情 a-bogus 签名失败，跳过")
            return None

        params.update(sign_params)

        try:
            data = await self._httpx_request("GET", url, self._build_api_headers(cookie_dict), params=params)
            return data.get("aweme_detail") or None
        except Exception as exc:
            logger.error(f"[{self.platform}] 详情 API 调用失败: {exc}")
            return None

    async def _call_creator_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用创作者主页 API。"""
        api_path = "/aweme/v1/web/aweme/post/"
        url = f"{self._HOST}{api_path}"

        params: dict[str, str] = {
            **self._build_common_params(cookie_dict),
            "sec_user_id": task.creator_id or "",
            "count": str(min(task.limit, 18)),  # 抖音单页上限 18
            "max_cursor": "0",
            "locate_query": "false",
            "publish_video_strategy_type": "2",
        }

        sign_params = await self._sign_via_browser(params, api_path, "GET")
        if not sign_params:
            logger.warning(f"[{self.platform}] 创作者 a-bogus 签名失败，跳过")
            return []

        params.update(sign_params)

        try:
            data = await self._httpx_request("GET", url, self._build_api_headers(cookie_dict), params=params)
            return data.get("aweme_list", []) or []
        except Exception as exc:
            logger.error(f"[{self.platform}] 创作者 API 调用失败: {exc}")
            return []

    async def _call_comments_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用评论 API。"""
        api_path = "/aweme/v1/web/comment/list/"
        url = f"{self._HOST}{api_path}"

        params: dict[str, str] = {
            **self._build_common_params(cookie_dict),
            "aweme_id": task.platform_note_id or "",
            "count": str(min(task.limit, 20)),
            "cursor": "0",
            "item_type": "0",
        }

        sign_params = await self._sign_via_browser(params, api_path, "GET")
        if not sign_params:
            logger.warning(f"[{self.platform}] 评论 a-bogus 签名失败，跳过")
            return []

        params.update(sign_params)

        try:
            data = await self._httpx_request("GET", url, self._build_api_headers(cookie_dict), params=params)
            return data.get("comments", []) or []
        except Exception as exc:
            logger.error(f"[{self.platform}] 评论 API 调用失败: {exc}")
            return []

    # ========================================================================
    # 数据映射
    # ========================================================================

    def _normalize_to_crawl_result(
        self, raw: dict[str, Any], crawl_type: str
    ) -> CrawlResult:
        """将抖音原始JSON映射为统一CrawlResult。"""
        aweme_id = raw.get("aweme_id", "") or raw.get("note_id", "")
        author = raw.get("author", {}) or raw.get("nickname_info", {}) or {}
        statistics = raw.get("statistics", {}) or raw.get("interaction_info", {}) or {}
        video = raw.get("video", {}) or {}

        # 视频封面
        cover_url = ""
        cover_obj = video.get("cover") or video.get("origin_cover") or {}
        url_list = cover_obj.get("url_list") or []
        if url_list:
            cover_url = url_list[0]

        # 评论数映射（抖音不同接口字段不一致）
        comment_count = (
            int(statistics.get("comment_count", 0) or 0)
            if statistics.get("comment_count") is not None
            else int(raw.get("comment_count", 0) or 0)
        )

        return CrawlResult(
            platform=self.platform,
            crawl_type=crawl_type,
            platform_note_id=str(aweme_id),
            title=raw.get("desc", "") or raw.get("note_title", "") or "",
            content=raw.get("desc", "") or "",
            author_name=author.get("nickname", "") or author.get("name", "") or "",
            author_id=str(author.get("uid", "") or author.get("sec_uid", "") or ""),
            like_count=int(statistics.get("digg_count", 0) or 0),
            comment_count=comment_count,
            share_count=int(statistics.get("share_count", 0) or 0),
            collect_count=int(statistics.get("collect_count", 0) or 0),
            play_count=int(statistics.get("play_count", 0) or 0),
            publish_time=str(raw.get("create_time", "") or ""),
            raw_json=raw,
        )
