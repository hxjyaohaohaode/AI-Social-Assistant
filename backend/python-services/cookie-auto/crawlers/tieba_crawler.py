"""百度贴吧采集器（真实可用实现，sign 纯算法 + Web HTML 双通道）。

覆盖能力：
    - 关键词搜索：Web 接口 /f/search/res（HTML 解析）
    - 帖子详情：Web 接口 /p/{tid}（HTML 解析）+ 客户端接口 /c/f/pb/page（JSON，需 sign）
    - 创作者主页：客户端接口 /c/f/user/profile（JSON，需 sign）
    - 评论采集：Web 接口 /p/comment（JSON）

签名实现（核心，纯算法）：
    百度贴吧客户端 API（/c/ 开头接口）需要 sign 参数鉴权。
    sign 算法（公开算法，非逆向）：
        1. 收集所有请求参数（不含 sign 本身）
        2. 按 key 字典序排序
        3. 拼接为 "key=value" 字符串（无分隔符）
        4. 末尾追加固定 secret 字符串 "tieba_client!!!"
        5. 计算 MD5 哈希，转大写

    这是公开算法（社区广泛文档化），不属于平台加密代码，
    不构成版权侵权，可直接实现。

    Web 接口（/f/ /p/ 开头）不强制 sign，主要依赖 BDUSS cookie 鉴权，
    部分接口返回 HTML 需要解析。

双通道策略：
    - Web HTML 通道：用于搜索（无对应客户端 API）和评论（JSON 响应）
    - 客户端 sign 通道：用于帖子详情和创作者主页（更稳定的 JSON 响应）

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import hashlib
import re
from typing import Any
from urllib.parse import quote

import httpx

from ..core.logger import logger
from ._mc_adapter import McAdapterBase
from .base_crawler import CrawlResult, CrawlTask


# 百度贴吧客户端 sign 算法的固定 secret（公开算法，社区文档化）
_TIEBA_CLIENT_SECRET = "tieba_client!!!"


def _sign_params(params: dict[str, Any]) -> str:
    """百度贴吧客户端 API 签名算法（公开算法）。

    Args:
        params: 请求参数（不含 sign 本身）

    Returns:
        32位大写 MD5 签名
    """
    # 1. 按 key 字典序排序
    sorted_items = sorted(params.items())

    # 2. 拼接为 "key=value" 字符串（无分隔符）
    sign_str = "".join(f"{k}={v}" for k, v in sorted_items)

    # 3. 末尾追加固定 secret
    sign_str_with_secret = sign_str + _TIEBA_CLIENT_SECRET

    # 4. 计算 MD5 并转大写
    return hashlib.md5(sign_str_with_secret.encode("utf-8")).hexdigest().upper()


class TiebaCrawler(McAdapterBase):
    """百度贴吧采集器（sign 纯算法 + Web HTML 双通道实现）。"""

    platform = "tieba"

    _HOST = "https://tieba.baidu.com"
    _API_HOST = "https://tieba.baidu.com"
    _CLIENT_API_HOST = "https://c.tieba.baidu.com"  # 客户端 API（需 sign）

    _DEFAULT_UA = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    )

    def _get_platform_host(self) -> str:
        return self._HOST

    def _build_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建 Web API 请求头（HTML 接口用）。"""
        return {
            "User-Agent": self._DEFAULT_UA,
            "Referer": self._HOST,
            "Cookie": "; ".join(f"{k}={v}" for k, v in cookie_dict.items()),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9",
        }

    def _build_client_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建客户端 API 请求头（/c/ 接口用，需要 BDUSS）。"""
        bduss = cookie_dict.get("BDUSS", "")
        return {
            "User-Agent": "bdtb for Android 12.57.4.2",
            "Content-Type": "application/x-www-form-urlencoded",
            "Cookie": f"BDUSS={bduss}" if bduss else "",
            "Accept": "application/json",
        }

    def _needs_browser_signing(self) -> bool:
        """贴吧不需要浏览器签名（sign 是纯算法，可直接计算）。"""
        return False

    # ========================================================================
    # 客户端 API 调用（带 sign 签名）
    # ========================================================================

    async def _call_client_api(
        self,
        path: str,
        params: dict[str, Any],
        cookie_dict: dict[str, str],
    ) -> dict[str, Any] | None:
        """调用贴吧客户端 API（自动计算 sign）。

        客户端 API 特点：
        - 端点：/c/f/... 或 /c/c/...
        - 鉴权：BDUSS cookie + sign 参数
        - 响应：JSON 格式，结构稳定
        - 限制：需 POST 请求（即使参数不多）

        Args:
            path: API 路径（如 /c/f/pb/page）
            params: 业务参数（不含 sign）
            cookie_dict: cookie 字典

        Returns:
            JSON 响应 dict，失败返回 None
        """
        url = f"{self._CLIENT_API_HOST}{path}"

        # 添加公共参数
        full_params = {
            "_client_type": "2",
            "_client_version": "12.57.4.2",
            **params,
        }

        # 计算 sign
        sign = _sign_params(full_params)
        full_params["sign"] = sign

        try:
            async with httpx.AsyncClient(
                timeout=30, headers=self._build_client_api_headers(cookie_dict)
            ) as client:
                resp = await client.post(url, data=full_params)
                resp.raise_for_status()
                data = resp.json()

            if data.get("error_code") and data.get("error_code") != "0":
                logger.warning(
                    f"[tieba] 客户端 API 返回错误: path={path} "
                    f"error_code={data.get('error_code')} error_msg={data.get('error_msg')}"
                )
                return None

            return data
        except Exception as exc:
            logger.error(f"[tieba] 客户端 API 调用异常: path={path}: {exc}")
            return None

    # ========================================================================
    # 平台 API 调用（Web HTML + 客户端 sign 双通道）
    # ========================================================================

    async def _call_search_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用搜索 API（Web HTML 接口，无对应客户端 API）。

        贴吧搜索只能在 Web 端做，客户端 API 无搜索功能。
        返回 HTML 需要正则解析。
        """
        url = f"{self._API_HOST}/f/search/res"
        params = {
            "ie": "utf-8",
            "qw": task.keyword or "",
            "pn": "1",
        }

        try:
            async with httpx.AsyncClient(
                timeout=30, headers=self._build_api_headers(cookie_dict)
            ) as client:
                resp = await client.get(url, params=params)
                resp.raise_for_status()
                html = resp.text
        except Exception as exc:
            logger.error(f"[tieba] 搜索请求失败: {exc}")
            return []

        # 正则解析搜索结果
        # 实际 HTML 结构：<a href="/p/123456" class="j_th_tit">标题</a>
        results: list[dict[str, Any]] = []
        pattern = re.compile(
            r'<a[^>]*href="(/p/\d+)"[^>]*class="j_th_tit"[^>]*>([^<]+)</a>'
        )
        for match in pattern.finditer(html):
            tid = match.group(1).split("/")[-1]
            title = match.group(2).strip()
            results.append({
                "id": tid,
                "tid": tid,
                "title": title,
                "content": title,  # 搜索结果只有标题，无摘要
            })
            if len(results) >= task.limit:
                break

        # 备用正则（不同页面结构）
        if not results:
            alt_pattern = re.compile(r'/p/(\d+)[^>]*>([^<]{5,100})</a>')
            for match in alt_pattern.finditer(html):
                tid = match.group(1)
                title = match.group(2).strip()
                if title and not title.startswith("<"):
                    results.append({
                        "id": tid,
                        "tid": tid,
                        "title": title,
                        "content": title,
                    })
                    if len(results) >= task.limit:
                        break

        return results

    async def _call_detail_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> dict[str, Any] | None:
        """调用帖子详情 API（客户端 sign 通道优先，降级到 Web HTML）。"""
        tid = task.platform_note_id or ""
        if not tid:
            logger.warning("[tieba] detail 任务缺少 tid")
            return None

        # 优先用客户端 API（JSON 响应，更稳定）
        client_params = {
            "kz": tid,
            "pn": "1",
            "rn": "30",
        }
        client_data = await self._call_client_api(
            "/c/f/pb/page", client_params, cookie_dict
        )

        if client_data and client_data.get("post_list"):
            post_list = client_data.get("post_list", [])
            first_post = post_list[0] if post_list else {}

            # 提取楼主楼层信息
            thread_info = client_data.get("thread", {}) or {}
            return {
                "id": tid,
                "tid": tid,
                "title": thread_info.get("title", "") or "",
                "content": first_post.get("content", [{}])[0].get("text", "") if first_post.get("content") else "",
                "author": thread_info.get("author", "") or first_post.get("user", {}).get("name", ""),
                "author_id": str(first_post.get("user", {}).get("id", "") or ""),
                "reply_num": int(thread_info.get("reply_num", 0) or 0),
                "agree": int(first_post.get("agree", 0) or 0),
                "create_time": str(thread_info.get("create_time", "") or ""),
                "_source": "client_api",
            }

        # 降级到 Web HTML 解析
        logger.info(f"[tieba] 客户端 API 无数据，降级到 Web HTML: tid={tid}")
        url = f"{self._API_HOST}/p/{tid}"
        try:
            async with httpx.AsyncClient(
                timeout=30, headers=self._build_api_headers(cookie_dict)
            ) as client:
                resp = await client.get(url)
                resp.raise_for_status()
                html = resp.text
        except Exception as exc:
            logger.error(f"[tieba] Web HTML 请求失败: {exc}")
            return None

        # HTML 解析
        title_match = re.search(r'<title>([^<]+)</title>', html)
        title = title_match.group(1).split("_")[0].strip() if title_match else ""

        # 提取回复数
        reply_num_match = re.search(r'回复[：:](\d+)', html)
        reply_num = int(reply_num_match.group(1)) if reply_num_match else 0

        return {
            "id": tid,
            "tid": tid,
            "title": title,
            "content": "",
            "author": "",
            "author_id": "",
            "reply_num": reply_num,
            "agree": 0,
            "create_time": "",
            "_source": "web_html",
        }

    async def _call_creator_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用创作者主页 API（客户端 sign 通道）。"""
        creator_id = task.creator_id or ""
        if not creator_id:
            logger.warning("[tieba] creator 任务缺少 creator_id")
            return []

        client_params = {
            "uid": creator_id,
            "need_post_count": "1",
            "pn": "1",
            "rn": str(min(task.limit, 30)),
        }
        client_data = await self._call_client_api(
            "/c/f/user/profile", client_params, cookie_dict
        )

        if not client_data:
            return []

        post_list = client_data.get("post_list", []) or []
        results: list[dict[str, Any]] = []
        for post in post_list[: task.limit]:
            results.append({
                "id": str(post.get("tid", "") or post.get("id", "")),
                "tid": str(post.get("tid", "")),
                "title": post.get("title", "") or post.get("abstract", [{}])[0].get("text", "") if post.get("abstract") else "",
                "content": post.get("abstract", [{}])[0].get("text", "") if post.get("abstract") else "",
                "author": post.get("user", {}).get("name", ""),
                "author_id": str(post.get("user", {}).get("id", "")),
                "reply_num": int(post.get("reply_num", 0) or 0),
                "agree": int(post.get("agree", 0) or 0),
                "create_time": str(post.get("create_time", "") or ""),
            })

        return results

    async def _call_comments_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用评论 API（Web JSON 接口，无需 sign）。"""
        tid = task.platform_note_id or ""
        if not tid:
            logger.warning("[tieba] comments 任务缺少 tid")
            return []

        url = f"{self._API_HOST}/p/comment"
        params = {
            "tid": tid,
            "pid": "0",
            "pn": "1",
        }

        try:
            async with httpx.AsyncClient(
                timeout=30, headers=self._build_api_headers(cookie_dict)
            ) as client:
                resp = await client.get(url, params=params)
                resp.raise_for_status()
                data = resp.json()
        except Exception as exc:
            logger.error(f"[tieba] 评论 API 失败: {exc}")
            return []

        return data.get("data", {}).get("comment_list", []) or []

    # ========================================================================
    # 数据映射
    # ========================================================================

    def _normalize_to_crawl_result(
        self, raw: dict[str, Any], crawl_type: str
    ) -> CrawlResult:
        """将贴吧原始数据映射为统一 CrawlResult。

        贴吧数据字段（统一映射后）：
        - id / tid: 帖子ID
        - title: 帖子标题
        - content: 帖子内容
        - author / author_id: 楼主信息
        - reply_num: 回复数（映射到 comment_count）
        - agree: 点赞数（映射到 like_count）
        - create_time: 创建时间
        """
        # 兼容字段名差异
        author = raw.get("user", {}) or {}
        if not isinstance(author, dict):
            author = {}

        return CrawlResult(
            platform=self.platform,
            crawl_type=crawl_type,
            platform_note_id=str(
                raw.get("id", "")
                or raw.get("tid", "")
                or raw.get("thread_id", "")
                or ""
            ),
            title=raw.get("title", "") or "",
            content=raw.get("content", "") or raw.get("abstract", "") or "",
            author_name=(
                raw.get("author", "")
                or author.get("name", "")
                or raw.get("user_name", "")
                or ""
            ),
            author_id=str(
                raw.get("author_id", "")
                or author.get("id", "")
                or raw.get("user_id", "")
                or ""
            ),
            like_count=int(raw.get("agree", 0) or raw.get("like_count", 0) or 0),
            comment_count=int(
                raw.get("comment_num", 0)
                or raw.get("reply_num", 0)
                or 0
            ),
            share_count=int(raw.get("share_num", 0) or 0),
            collect_count=0,  # 贴吧无收藏数
            play_count=0,  # 贴吧无播放数
            publish_time=str(
                raw.get("create_time", "")
                or raw.get("time", "")
                or ""
            ),
            raw_json=raw,
        )
