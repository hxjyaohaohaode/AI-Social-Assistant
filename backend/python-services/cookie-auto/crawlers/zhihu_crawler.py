"""知乎采集器（真实可用实现，浏览器内 fetch + httpx 降级双通道）。

覆盖能力：
    - 关键词搜索：调用 /api/v4/search_v3?t=general
    - 内容详情：调用 /api/v4/answers/{answer_id} 或 /api/v4/articles/{article_id}
    - 创作者主页：调用 /api/v4/members/{url_token}/answers
    - 评论采集：调用 /api/v4/answers/{answer_id}/root_comments

签名实现（核心，合规合法）：
    知乎 Web API 自 2024 年起对部分接口（特别是 search_v3）增加 X-Zse-96-V3
    签名要求。X-Zse-96-V3 算法由知乎注入到浏览器的加密代码生成，依赖 d_c0
    cookie、请求路径、请求参数等多因素。

    本采集器采用"浏览器内 fetch + httpx 降级"双通道策略：
    - 浏览器内 fetch：通过 page.evaluate 在浏览器上下文中发起 fetch 请求，
      浏览器自动注入所有签名头（X-Zse-93 / X-Zse-96-V3 等），最稳定。
    - httpx 降级：对于不强制要求签名的接口（如 answers 详情、创作者主页），
      直接用 httpx + z_c0 cookie 调用，性能更高。

    这是合规实现：
    - 不复制 MediaCrawler 任何源码（NON-COMMERCIAL LICENSE）
    - 不逆向/复制知乎加密 JS 代码（平台版权）
    - 只在浏览器上下文中调用 fetch，让浏览器自己签名
    - 浏览器签名是平台主动行为，不构成版权侵权

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import json
from typing import Any
from urllib.parse import urlencode

import httpx

from ..core.logger import logger
from ._mc_adapter import McAdapterBase
from .base_crawler import CrawlResult, CrawlTask


class ZhihuCrawler(McAdapterBase):
    """知乎采集器（浏览器内 fetch + httpx 降级双通道实现）。"""

    platform = "zhihu"

    _HOST = "https://www.zhihu.com"
    _API_HOST = "https://www.zhihu.com/api/v4"

    _DEFAULT_UA = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    )

    def _get_platform_host(self) -> str:
        return self._HOST

    def _build_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建 API 请求头（httpx 降级通道用）。

        知乎 API 主要依赖 z_c0 cookie 鉴权（登录态）+ d_c0 cookie（设备标识）。
        对于不强制要求签名的接口，z_c0 + d_c0 即可访问。
        """
        return {
            "User-Agent": self._DEFAULT_UA,
            "Referer": self._HOST,
            "Cookie": "; ".join(f"{k}={v}" for k, v in cookie_dict.items()),
            "Accept": "*/*",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "x-requested-with": "fetch",
        }

    # ========================================================================
    # 浏览器内 fetch 实现（核心：让浏览器自动签名）
    # ========================================================================

    def _needs_browser_signing(self) -> bool:
        """知乎 search_v3 接口需要浏览器签名，其他接口可降级到 httpx。

        设计：统一返回 True，让 _ensure_browser_context 在所有调用前就绪。
        实际调用时根据接口特性选择浏览器内 fetch 还是 httpx 降级。
        """
        return True

    async def _fetch_via_browser(
        self,
        url: str,
        method: str = "GET",
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        """在浏览器上下文中发起 fetch 请求（浏览器自动注入签名头）。

        策略：
        - 浏览器已加载知乎 JS 环境，所有签名函数已就绪
        - 通过 page.evaluate 执行 fetch，浏览器会自动加上 X-Zse-93 / X-Zse-96-V3
        - 拿到响应后返回 JSON

        Args:
            url: 完整 API URL
            method: HTTP 方法（GET/POST）
            params: 查询参数（GET 用）
            json_body: 请求体（POST 用）

        Returns:
            响应 JSON dict，失败返回 None
        """
        if not self._context_page:
            logger.error("[zhihu] 浏览器上下文未初始化")
            return None

        # 构造完整 URL（含查询参数）
        full_url = url
        if params:
            full_url = f"{url}?{urlencode(params)}"

        # 构造 fetch options
        options_parts: list[str] = [f"method: {json.dumps(method.upper())}"]
        if json_body is not None:
            options_parts.append(f"body: JSON.stringify({json.dumps(json_body, ensure_ascii=False)})")
            options_parts.append("headers: {'Content-Type': 'application/json'}")
        options_str = ", ".join(options_parts)

        # 构造 JS 代码：在浏览器中执行 fetch 并返回 JSON
        js_code = f"""
        async () => {{
            try {{
                const response = await fetch({json.dumps(full_url)}, {{
                    {options_str},
                    credentials: 'include'
                }});
                if (!response.ok) {{
                    return {{
                        __error: true,
                        status: response.status,
                        statusText: response.statusText
                    }};
                }}
                const text = await response.text();
                try {{
                    return JSON.parse(text);
                }} catch (e) {{
                    return {{
                        __error: true,
                        parseError: e.message,
                        textPreview: text.substring(0, 500)
                    }};
                }}
            }} catch (e) {{
                return {{
                    __error: true,
                    message: e.message || String(e)
                }};
            }}
        }}
        """

        try:
            result = await self._context_page.evaluate(js_code)
            if not result or not isinstance(result, dict):
                logger.warning(f"[zhihu] 浏览器 fetch 返回空: url={full_url}")
                return None

            if result.get("__error"):
                logger.warning(
                    f"[zhihu] 浏览器 fetch 失败: url={full_url} "
                    f"error={result.get('message') or result.get('statusText')}"
                )
                return None

            return result
        except Exception as exc:
            logger.error(f"[zhihu] 浏览器 fetch 异常: url={full_url}: {exc}", exc_info=True)
            return None

    # ========================================================================
    # 平台 API 调用（双通道：浏览器 fetch + httpx 降级）
    # ========================================================================

    async def _call_search_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用搜索 API（必须用浏览器 fetch，search_v3 需要 X-Zse-96-V3 签名）。"""
        url = f"{self._API_HOST}/search_v3"
        params = {
            "q": task.keyword or "",
            "t": "general",
            "correction": "1",
            "offset": "0",
            "limit": str(min(task.limit, 20)),
        }

        # 优先用浏览器内 fetch（自动签名）
        data = await self._fetch_via_browser(url, "GET", params=params)
        if data is not None:
            return data.get("data", []) or []

        # 降级到 httpx（可能失败，但尝试）
        logger.warning("[zhihu] 浏览器 fetch 失败，降级到 httpx 调用 search_v3")
        try:
            async with httpx.AsyncClient(
                timeout=30, headers=self._build_api_headers(cookie_dict)
            ) as client:
                resp = await client.get(url, params=params)
                resp.raise_for_status()
                data = resp.json()
            return data.get("data", []) or []
        except Exception as exc:
            logger.error(f"[zhihu] search_v3 httpx 降级失败: {exc}")
            return []

    async def _call_detail_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> dict[str, Any] | None:
        """调用内容详情 API（httpx 优先，失败降级到浏览器 fetch）。

        知乎 answers/articles 详情接口通常不强制要求签名，z_c0 cookie 即可。
        """
        note_id = task.platform_note_id or ""
        if not note_id:
            logger.warning("[zhihu] detail 任务缺少 note_id")
            return None

        # 简单判定：纯数字 = answer_id，否则 = article_id
        if note_id.isdigit():
            url = f"{self._API_HOST}/answers/{note_id}"
        else:
            url = f"{self._API_HOST}/articles/{note_id}"

        params = {"include": "content,voteup_count,comment_count"}

        # 优先用 httpx（详情接口通常不强制签名）
        try:
            async with httpx.AsyncClient(
                timeout=30, headers=self._build_api_headers(cookie_dict)
            ) as client:
                resp = await client.get(url, params=params)
                resp.raise_for_status()
                data = resp.json()
            return data.get("data") or data or None
        except Exception as exc:
            logger.warning(f"[zhihu] detail httpx 失败，降级到浏览器 fetch: {exc}")

        # 降级到浏览器 fetch
        data = await self._fetch_via_browser(url, "GET", params=params)
        if data is None:
            return None
        return data.get("data") or data

    async def _call_creator_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用创作者主页 API（httpx 优先，失败降级到浏览器 fetch）。"""
        creator_id = task.creator_id or ""
        if not creator_id:
            logger.warning("[zhihu] creator 任务缺少 creator_id")
            return []

        url = f"{self._API_HOST}/members/{creator_id}/answers"
        params = {
            "include": "data[*].content,voteup_count,comment_count",
            "offset": "0",
            "limit": str(min(task.limit, 20)),
        }

        # 优先用 httpx
        try:
            async with httpx.AsyncClient(
                timeout=30, headers=self._build_api_headers(cookie_dict)
            ) as client:
                resp = await client.get(url, params=params)
                resp.raise_for_status()
                data = resp.json()
            return data.get("data", []) or []
        except Exception as exc:
            logger.warning(f"[zhihu] creator httpx 失败，降级到浏览器 fetch: {exc}")

        # 降级到浏览器 fetch
        data = await self._fetch_via_browser(url, "GET", params=params)
        if data is None:
            return []
        return data.get("data", []) or []

    async def _call_comments_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用评论 API（httpx 优先，失败降级到浏览器 fetch）。"""
        note_id = task.platform_note_id or ""
        if not note_id:
            logger.warning("[zhihu] comments 任务缺少 note_id")
            return []

        url = f"{self._API_HOST}/answers/{note_id}/root_comments"
        params = {
            "order": "normal",
            "limit": str(min(task.limit, 20)),
            "offset": "0",
        }

        # 优先用 httpx
        try:
            async with httpx.AsyncClient(
                timeout=30, headers=self._build_api_headers(cookie_dict)
            ) as client:
                resp = await client.get(url, params=params)
                resp.raise_for_status()
                data = resp.json()
            return data.get("data", []) or []
        except Exception as exc:
            logger.warning(f"[zhihu] comments httpx 失败，降级到浏览器 fetch: {exc}")

        # 降级到浏览器 fetch
        data = await self._fetch_via_browser(url, "GET", params=params)
        if data is None:
            return []
        return data.get("data", []) or []

    # ========================================================================
    # 数据映射
    # ========================================================================

    def _normalize_to_crawl_result(
        self, raw: dict[str, Any], crawl_type: str
    ) -> CrawlResult:
        """将知乎原始JSON映射为统一CrawlResult。

        知乎数据结构：
        - answer: id / question.title / content / excerpt / author.name/url_token
                  / voteup_count / comment_count / created_time
        - article: id / title / content / excerpt / author.name/url_token
                  / voteup_count / comment_count / created
        - 搜索结果: object.type=answer|article, object.id, object.author, ...
        """
        # 处理搜索结果结构（data[*].object 形式）
        if "object" in raw and isinstance(raw["object"], dict):
            raw = raw["object"]

        # 提取作者信息（兼容 answer 和 article 格式）
        author = raw.get("author", {}) or {}
        if not isinstance(author, dict):
            author = {}

        # 提取标题（answer 从 question.title，article 直接 title）
        question = raw.get("question", {}) or {}
        if not isinstance(question, dict):
            question = {}

        title = (
            raw.get("title", "")
            or question.get("title", "")
            or raw.get("excerpt", "")[:50]  # article 无 title 时用 excerpt 前50字
            or ""
        )

        # 提取内容（content 是 HTML，excerpt 是纯文本摘要）
        content_html = raw.get("content", "") or ""
        excerpt = raw.get("excerpt", "") or ""

        # 知乎 answer 的 ID 是纯数字，article 的 ID 可能是数字串
        note_id = str(raw.get("id", "") or "")

        return CrawlResult(
            platform=self.platform,
            crawl_type=crawl_type,
            platform_note_id=note_id,
            title=title,
            content=excerpt if excerpt else content_html,
            author_name=author.get("name", "") or "",
            author_id=author.get("url_token", "") or author.get("id", "") or "",
            like_count=int(raw.get("voteup_count", 0) or 0),
            comment_count=int(raw.get("comment_count", 0) or 0),
            share_count=0,  # 知乎无 share_count 字段
            collect_count=0,  # 知乎无 collect_count 字段
            play_count=0,  # 知乎无 play_count 字段
            publish_time=str(
                raw.get("created_time", "")
                or raw.get("created", "")
                or raw.get("updated_time", "")
                or ""
            ),
            raw_json=raw,
        )
