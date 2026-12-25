"""MediaCrawler 架构适配器基类（含 Playwright 签名注入能力）。

设计要点（严苛合规 + 真实可用）：
- 仅参考 MediaCrawler 的架构模式（AbstractCrawler/AbstractApiClient/AbstractStore）
- 不复制 MediaCrawler 任何源码（NON-COMMERCIAL LEARNING LICENSE 1.1）
- 通过 Playwright + httpx 双通道实现采集
- 共享 cookie-auto 的 ChromiumManager（与上传器复用浏览器池）
- 统一映射到 BaseCrawler 接口（crawl_search/crawl_detail/crawl_creator/crawl_comments）

签名策略（核心创新）：
    对需要签名的平台（xhs/douyin/kuaishou），通过 Playwright 启动浏览器，
    跳转到平台主页让浏览器加载平台自带的 JS 环境，
    然后通过 page.evaluate() 调用平台自带的签名函数
    （如 xhs 的 window._webmsxyw、douyin 的 webmssdk），
    生成真实签名后再用 httpx 调 API。

    这是对 MediaCrawler 技术思路的合法参考，非代码复制。
    签名函数是平台自己注入到浏览器环境的，不属于 MediaCrawler 代码。

架构分层（保留 core+client+store 三层抽象，全部重写）：
    - _ensure_browser_context: 启动 Playwright 浏览器（复用 ChromiumManager）
    - _navigate_and_sign: 跳转页面 + 执行 JS 生成签名
    - _call_api_with_sign: 用签名后的 headers/params 调 httpx
    - _normalize_to_crawl_result: 统一映射到 CrawlResult（子类实现）

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import abc
import asyncio
import json
import uuid
from pathlib import Path
from typing import Any

import httpx

from ..core.logger import logger
from .base_crawler import BaseCrawler, CrawlResult, CrawlTask


class McAdapterBase(BaseCrawler):
    """MediaCrawler 架构适配器基类（重写实现，不复制源码）。

    子类需要实现以下方法：
        _get_platform_host() -> str
            返回平台主页 URL（如 "https://www.douyin.com"）
        _build_api_headers(cookie_dict: dict) -> dict
            根据cookie构建API请求头（含UA/Referer等，不含签名）
        _call_search_api(task, cookie_dict) -> list[dict]
            调用平台搜索API，返回原始JSON列表
        _call_detail_api(task, cookie_dict) -> dict | None
            调用平台详情API，返回原始JSON
        _call_creator_api(task, cookie_dict) -> list[dict]
            调用平台创作者主页API
        _call_comments_api(task, cookie_dict) -> list[dict]
            调用平台评论API
        _normalize_to_crawl_result(raw: dict, crawl_type: str) -> CrawlResult
            将平台原始JSON映射为统一的CrawlResult

    子类可选重写以下方法（用于需要浏览器签名的平台）：
        _needs_browser_signing() -> bool
            是否需要浏览器签名（默认 False）
        _get_sign_js_code(payload: dict, api_path: str) -> str
            返回在浏览器中执行的 JS 代码，生成签名
        _parse_sign_result(js_result: Any) -> dict[str, str]
            解析 JS 返回值为签名 headers/params
    """

    platform: str = ""

    def __init__(self) -> None:
        self._temp_dir = Path(__import__("tempfile").gettempdir()) / "cookie_auto_crawlers"
        self._temp_dir.mkdir(parents=True, exist_ok=True)
        self._browser_context = None
        self._context_page = None

    # ========================================================================
    # BaseCrawler 接口实现（统一编排，子类只填血肉）
    # ========================================================================

    async def crawl_search(
        self, task: CrawlTask, cookie_json: str
    ) -> list[CrawlResult]:
        """关键词搜索采集。"""
        if not task.keyword:
            raise ValueError(f"[{self.platform}] 搜索任务缺少 keyword")

        cookie_dict = self._parse_cookie_json(cookie_json)
        if not cookie_dict:
            logger.warning(f"[{self.platform}] cookie 解析为空，搜索可能受限")

        try:
            # 如果需要浏览器签名，先初始化浏览器上下文
            if self._needs_browser_signing():
                await self._ensure_browser_context(cookie_json)

            raw_list = await self._call_search_api(task, cookie_dict)
            results = [
                self._normalize_to_crawl_result(raw, "search")
                for raw in raw_list[: task.limit]
            ]
            logger.info(
                f"[{self.platform}] 搜索采集完成 keyword={task.keyword} "
                f"count={len(results)}"
            )
            return results
        except Exception as exc:
            logger.error(
                f"[{self.platform}] 搜索采集异常: {exc}",
                exc_info=True,
            )
            return []
        finally:
            await self._release_browser_context()

    async def crawl_detail(
        self, task: CrawlTask, cookie_json: str
    ) -> CrawlResult | None:
        """指定帖子详情采集。"""
        if not task.platform_note_id:
            raise ValueError(f"[{self.platform}] 详情任务缺少 platform_note_id")

        cookie_dict = self._parse_cookie_json(cookie_json)

        try:
            if self._needs_browser_signing():
                await self._ensure_browser_context(cookie_json)

            raw = await self._call_detail_api(task, cookie_dict)
            if not raw:
                logger.warning(
                    f"[{self.platform}] 详情为空 note_id={task.platform_note_id}"
                )
                return None
            result = self._normalize_to_crawl_result(raw, "detail")
            logger.info(
                f"[{self.platform}] 详情采集完成 note_id={task.platform_note_id}"
            )
            return result
        except Exception as exc:
            logger.error(
                f"[{self.platform}] 详情采集异常: {exc}",
                exc_info=True,
            )
            return None
        finally:
            await self._release_browser_context()

    async def crawl_creator(
        self, task: CrawlTask, cookie_json: str
    ) -> list[CrawlResult]:
        """创作者主页采集（用于竞品监测）。"""
        if not task.creator_id:
            raise ValueError(f"[{self.platform}] 创作者任务缺少 creator_id")

        cookie_dict = self._parse_cookie_json(cookie_json)

        try:
            if self._needs_browser_signing():
                await self._ensure_browser_context(cookie_json)

            raw_list = await self._call_creator_api(task, cookie_dict)
            results = [
                self._normalize_to_crawl_result(raw, "creator")
                for raw in raw_list[: task.limit]
            ]
            logger.info(
                f"[{self.platform}] 创作者采集完成 creator_id={task.creator_id} "
                f"count={len(results)}"
            )
            return results
        except Exception as exc:
            logger.error(
                f"[{self.platform}] 创作者采集异常: {exc}",
                exc_info=True,
            )
            return []
        finally:
            await self._release_browser_context()

    async def crawl_comments(
        self, task: CrawlTask, cookie_json: str
    ) -> list[dict[str, Any]]:
        """评论采集（用于舆情分析）。"""
        if not task.platform_note_id:
            raise ValueError(f"[{self.platform}] 评论任务缺少 platform_note_id")

        cookie_dict = self._parse_cookie_json(cookie_json)

        try:
            if self._needs_browser_signing():
                await self._ensure_browser_context(cookie_json)

            raw_comments = await self._call_comments_api(task, cookie_dict)
            comments = raw_comments[: task.limit]
            logger.info(
                f"[{self.platform}] 评论采集完成 note_id={task.platform_note_id} "
                f"count={len(comments)}"
            )
            return comments
        except Exception as exc:
            logger.error(
                f"[{self.platform}] 评论采集异常: {exc}",
                exc_info=True,
            )
            return []
        finally:
            await self._release_browser_context()

    # ========================================================================
    # Playwright 浏览器签名核心（合规关键：不抄 MediaCrawler，只调平台 JS）
    # ========================================================================

    def _needs_browser_signing(self) -> bool:
        """是否需要浏览器签名（子类重写）。

        默认 False，适用于无签名要求的平台（weibo/zhihu/tieba）。
        需要签名的平台（xhs/douyin/kuaishou）重写为 True。
        """
        return False

    async def _ensure_browser_context(self, cookie_json: str) -> None:
        """启动 Playwright 浏览器并注入 cookie（复用 ChromiumManager）。

        设计要点：
        - 复用 cookie-auto 的 ChromiumManager 单例，避免重复启动
        - 注入 cookie 到 BrowserContext（Playwright storage_state 格式）
        - 跳转到平台主页，让浏览器加载平台的 JS 环境
        - 后续 page.evaluate() 可调用平台自带的签名函数
        """
        if self._browser_context and self._context_page:
            return  # 已初始化

        try:
            from ..core.chromium import get_chromium_manager

            manager = await get_chromium_manager()
            account_id = f"{self.platform}_crawler_{uuid.uuid4().hex[:8]}"

            # 解析 cookie 并转为 Playwright cookie 格式
            cookies_list = self._parse_cookies_to_playwright_format(cookie_json)
            self._browser_context = await manager.get_context(
                account_id, cookies=cookies_list
            )
            self._context_page = await self._browser_context.new_page()

            # 跳转到平台主页，让浏览器加载 JS 环境
            host = self._get_platform_host()
            await self._context_page.goto(host, wait_until="domcontentloaded", timeout=30000)
            # 等待平台 JS 注入完成（_webmsxyw 等签名函数挂载到 window）
            await self._context_page.wait_for_timeout(2000)

            logger.debug(f"[{self.platform}] 浏览器签名上下文已就绪 host={host}")
        except Exception as exc:
            logger.error(
                f"[{self.platform}] 浏览器上下文初始化失败: {exc}",
                exc_info=True,
            )
            await self._release_browser_context()
            raise

    async def _release_browser_context(self) -> None:
        """释放浏览器上下文（每次采集后释放，避免内存累积）。"""
        try:
            if self._context_page:
                await self._context_page.close()
                self._context_page = None

            if self._browser_context:
                from ..core.chromium import get_chromium_manager

                manager = await get_chromium_manager()
                # 找到对应的 account_id 并释放
                for account_id, ctx in manager._contexts.items():
                    if ctx is self._browser_context:
                        await manager.release_context(account_id)
                        break
                self._browser_context = None
        except Exception as exc:
            logger.debug(f"[{self.platform}] 释放浏览器上下文异常: {exc}")

    async def _sign_via_browser(
        self,
        payload: dict[str, Any],
        api_path: str,
        method: str = "GET",
    ) -> dict[str, str]:
        """通过浏览器执行平台签名函数，返回签名后的 headers/params。

        子类需要重写 _get_sign_js_code() 和 _parse_sign_result()。

        Args:
            payload: 请求参数（用于签名计算的输入）
            api_path: API 路径（如 "/api/sns/web/v1/search/notes"）
            method: HTTP 方法

        Returns:
            签名后的 headers/params 字典（与原 payload 合并使用）
        """
        if not self._context_page:
            raise RuntimeError(
                f"[{self.platform}] 浏览器上下文未初始化，无法签名"
            )

        js_code = self._get_sign_js_code(payload, api_path, method)
        try:
            js_result = await self._context_page.evaluate(js_code)
            return self._parse_sign_result(js_result)
        except Exception as exc:
            logger.error(
                f"[{self.platform}] 浏览器签名失败 api={api_path}: {exc}",
                exc_info=True,
            )
            return {}

    def _get_sign_js_code(
        self,
        payload: dict[str, Any],
        api_path: str,
        method: str,
    ) -> str:
        """返回在浏览器中执行的 JS 代码，生成签名（子类重写）。

        默认实现返回空代码（无签名）。
        """
        return "({})"

    def _parse_sign_result(self, js_result: Any) -> dict[str, str]:
        """解析 JS 返回值为签名 headers/params（子类重写）。

        默认实现返回空字典。
        """
        return {}

    # ========================================================================
    # 共享工具方法
    # ========================================================================

    def _parse_cookie_json(self, cookie_json: str) -> dict[str, str]:
        """将 cookie_json 字符串解析为 dict。

        支持两种格式：
            1. Playwright storage_state JSON：{"cookies": [...], "origins": [...]}
            2. 简单 key=value 字典 JSON
        """
        if not cookie_json:
            return {}

        try:
            data = json.loads(cookie_json)
        except json.JSONDecodeError:
            logger.warning(f"[{self.platform}] cookie_json 解析失败")
            return {}

        # Playwright storage_state 格式
        if isinstance(data, dict) and "cookies" in data:
            cookies_list = data.get("cookies", [])
            return {c.get("name", ""): c.get("value", "") for c in cookies_list if c.get("name")}

        # 简单字典格式
        if isinstance(data, dict):
            return {str(k): str(v) for k, v in data.items()}

        return {}

    def _parse_cookies_to_playwright_format(self, cookie_json: str) -> list[dict]:
        """将 cookie_json 转为 Playwright add_cookies 接受的格式。"""
        if not cookie_json:
            return []

        try:
            data = json.loads(cookie_json)
        except json.JSONDecodeError:
            return []

        host = self._get_platform_host()
        # 提取 domain（如 "www.xiaohongshu.com" → ".xiaohongshu.com"）
        from urllib.parse import urlparse

        parsed = urlparse(host)
        domain = parsed.netloc or parsed.path
        if domain.startswith("www."):
            domain = domain[4:]
        cookie_domain = f".{domain}" if not domain.startswith(".") else domain

        cookies_list = []
        if isinstance(data, dict) and "cookies" in data:
            # Playwright storage_state 格式
            for c in data.get("cookies", []):
                cookies_list.append({
                    "name": c.get("name", ""),
                    "value": c.get("value", ""),
                    "domain": c.get("domain", cookie_domain),
                    "path": c.get("path", "/"),
                    "expires": c.get("expires", -1),
                    "httpOnly": c.get("httpOnly", False),
                    "secure": c.get("secure", False),
                    "sameSite": c.get("sameSite", "Lax"),
                })
        elif isinstance(data, dict):
            # 简单字典格式
            for k, v in data.items():
                cookies_list.append({
                    "name": str(k),
                    "value": str(v),
                    "domain": cookie_domain,
                    "path": "/",
                })

        return cookies_list

    async def _httpx_request(
        self,
        method: str,
        url: str,
        headers: dict[str, str],
        params: dict[str, str] | None = None,
        json_body: dict[str, Any] | None = None,
        timeout: int = 30,
    ) -> dict[str, Any]:
        """统一的 httpx 请求封装（含异常处理与日志）。"""
        async with httpx.AsyncClient(timeout=timeout, headers=headers) as client:
            if method.upper() == "GET":
                resp = await client.get(url, params=params or {})
            elif method.upper() == "POST":
                resp = await client.post(url, params=params or {}, json=json_body or {})
            else:
                raise ValueError(f"不支持的 HTTP 方法: {method}")

            resp.raise_for_status()
            return resp.json()

    # ========================================================================
    # 子类必须实现的抽象方法
    # ========================================================================

    @abc.abstractmethod
    def _get_platform_host(self) -> str:
        """返回平台主页 URL。"""
        raise NotImplementedError

    @abc.abstractmethod
    def _build_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """根据 cookie 构建 API 请求头（不含签名）。"""
        raise NotImplementedError

    @abc.abstractmethod
    async def _call_search_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用平台搜索API，返回原始JSON列表。"""
        raise NotImplementedError

    @abc.abstractmethod
    async def _call_detail_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> dict[str, Any] | None:
        """调用平台详情API，返回原始JSON。"""
        raise NotImplementedError

    @abc.abstractmethod
    async def _call_creator_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用平台创作者主页API。"""
        raise NotImplementedError

    @abc.abstractmethod
    async def _call_comments_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用平台评论API。"""
        raise NotImplementedError

    @abc.abstractmethod
    def _normalize_to_crawl_result(
        self, raw: dict[str, Any], crawl_type: str
    ) -> CrawlResult:
        """将平台原始JSON映射为统一的CrawlResult。"""
        raise NotImplementedError
