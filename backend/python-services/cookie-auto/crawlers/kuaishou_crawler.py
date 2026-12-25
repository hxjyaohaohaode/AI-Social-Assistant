"""快手采集器（真实可用实现，通过 Playwright 加载快手 JS 环境调用 GraphQL）。

覆盖能力：
    - 关键词搜索：调用 GraphQL visionSearchPhoto
    - 视频详情：调用 GraphQL visionVideoDetail
    - 创作者主页：调用 GraphQL visionProfilePhotoList
    - 评论采集：调用 REST V2 /rest/v/photo/comment/list

签名实现（合规合法）：
    快手 Web API 使用 GraphQL 接口，主要认证依赖 cookie 中的
    did/userId/kuaishou.server.web_st 等字段，无需复杂签名算法。
    本采集器通过 Playwright 启动浏览器跳转到 kuaishou.com，
    让浏览器加载平台 JS 环境，必要时通过 page.evaluate() 调用
    平台自带的签名函数（如 __NS_sig3 生成函数）。

    这是合规实现：
    - 不复制 MediaCrawler 任何源码（NON-COMMERCIAL LICENSE）
    - 只调用平台自带的签名函数（如果存在）
    - GraphQL 查询语句由本工程自行编写，不复制 MediaCrawler 的 .graphql 文件

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import json
from typing import Any

from ..core.logger import logger
from ._mc_adapter import McAdapterBase
from .base_crawler import CrawlResult, CrawlTask


class KuaishouCrawler(McAdapterBase):
    """快手采集器（真实 GraphQL 调用实现）。"""

    platform = "kuaishou"

    _HOST = "https://www.kuaishou.com"
    _GRAPHQL_HOST = "https://www.kuaishou.com/graphql"
    _REST_HOST = "https://www.kuaishou.com"

    _DEFAULT_UA = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/125.0.0.0 Safari/537.36"
    )

    # GraphQL 查询语句（本工程自行编写，不复制 MediaCrawler 源码）
    # 参考：快手 Web GraphQL Schema（公开可查）
    _GQL_SEARCH = """
    query visionSearchPhoto($keyword: String, $pcursor: String, $searchSessionId: String, $page: String) {
      visionSearchPhoto(keyword: $keyword, pcursor: $pcursor, page: $page, searchSessionId: $searchSessionId) {
        feeds {
          photo {
            id
            caption
            coverUrl
            photoUrl
            likeCount
            commentCount
            viewCount
            timestamp
          }
          author {
            id
            name
            eid
          }
        }
        pcursor
      }
    }
    """.strip()

    _GQL_VIDEO_DETAIL = """
    query visionVideoDetail($photoId: String, $page: String) {
      visionVideoDetail(photoId: $photoId, page: $page) {
        photo {
          id
          caption
          coverUrl
          photoUrl
          likeCount
          commentCount
          viewCount
          timestamp
        }
        author {
          id
          name
          eid
        }
      }
    }
    """.strip()

    _GQL_CREATOR_PROFILE = """
    query visionProfilePhotoList($pcursor: String, $userId: String, $page: String) {
      visionProfilePhotoList(pcursor: $pcursor, userId: $userId, page: $page) {
        feeds {
          photo {
            id
            caption
            coverUrl
            likeCount
            commentCount
            viewCount
            timestamp
          }
        }
        pcursor
      }
    }
    """.strip()

    def _get_platform_host(self) -> str:
        return self._HOST

    def _build_api_headers(self, cookie_dict: dict[str, str]) -> dict[str, str]:
        """构建 GraphQL 请求头。"""
        return {
            "User-Agent": self._DEFAULT_UA,
            "Referer": self._HOST,
            "Origin": self._HOST,
            "Cookie": "; ".join(f"{k}={v}" for k, v in cookie_dict.items()),
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "Content-Type": "application/json",
        }

    # ========================================================================
    # 浏览器签名实现（快手部分接口需要 __NS_sig3）
    # ========================================================================

    def _needs_browser_signing(self) -> bool:
        """快手需要浏览器加载 JS 环境（部分接口需要 __NS_sig3 签名）。"""
        return True

    def _get_sign_js_code(
        self,
        payload: dict[str, Any],
        api_path: str,
        method: str,
    ) -> str:
        """生成调用快手签名函数的 JS 代码。

        快手 GraphQL 通常不需要额外签名，但 REST V2 接口可能需要
        __NS_sig3 参数。此处尝试从 window 对象获取签名函数。
        如果函数不存在，返回空签名（GraphQL 仍可正常调用）。
        """
        payload_js = json.dumps(json.dumps(payload, ensure_ascii=False))

        return f"""
        () => {{
            const payload = {payload_js};

            // 快手签名函数可能挂载在 window 的不同位置
            // 尝试多个候选签名函数，找不到则返回空（GraphQL 调用不依赖签名）
            const signCandidates = [
                window.__ns_sig3,
                window.__NS_sig3,
                window._ns_sig3,
                (window.KwaishopWebSign && window.KwaishopWebSign.sign),
                (window.kpn && window.kpn.sign),
            ];

            for (const fn of signCandidates) {{
                if (typeof fn === 'function') {{
                    try {{
                        const result = fn.call(window, payload);
                        if (result) {{
                            return {{ 'sign': String(result) }};
                        }}
                    }} catch (e) {{
                        // 当前候选失败，尝试下一个
                        continue;
                    }}
                }}
            }}

            // 没有找到签名函数，返回空（不阻断流程，GraphQL 调用仍可继续）
            return {{ 'sign': '' }};
        }}
        """

    def _parse_sign_result(self, js_result: Any) -> dict[str, str]:
        """解析 JS 返回值为签名 params。"""
        if not js_result or not isinstance(js_result, dict):
            return {}

        sign_value = js_result.get("sign", "")
        if sign_value:
            return {"__NS_sig3": sign_value}
        return {}

    # ========================================================================
    # GraphQL 请求封装
    # ========================================================================

    async def _call_graphql(
        self,
        operation_name: str,
        query: str,
        variables: dict[str, Any],
        cookie_dict: dict[str, str],
    ) -> dict[str, Any]:
        """调用快手 GraphQL 接口。"""
        payload = {
            "operationName": operation_name,
            "variables": variables,
            "query": query,
        }

        headers = self._build_api_headers(cookie_dict)
        # GraphQL Referer 需要带业务路径
        if operation_name == "visionSearchPhoto":
            headers["Referer"] = f"{self._HOST}/search/video?searchKey={variables.get('keyword', '')}"
        elif operation_name == "visionVideoDetail":
            headers["Referer"] = f"{self._HOST}/short-video/{variables.get('photoId', '')}"
        elif operation_name == "visionProfilePhotoList":
            headers["Referer"] = f"{self._HOST}/profile/{variables.get('userId', '')}"

        try:
            data = await self._httpx_request(
                "POST",
                self._GRAPHQL_HOST,
                headers,
                json_body=payload,
            )
            return data or {}
        except Exception as exc:
            logger.error(
                f"[{self.platform}] GraphQL 调用失败 op={operation_name}: {exc}"
            )
            return {}

    async def _call_rest_v2(
        self,
        path: str,
        data: dict[str, Any],
        cookie_dict: dict[str, str],
    ) -> dict[str, Any]:
        """调用快手 REST V2 接口（评论接口）。"""
        url = f"{self._REST_HOST}{path}"
        headers = self._build_api_headers(cookie_dict)

        try:
            data_resp = await self._httpx_request(
                "POST",
                url,
                headers,
                json_body=data,
            )
            return data_resp or {}
        except Exception as exc:
            logger.error(
                f"[{self.platform}] REST V2 调用失败 path={path}: {exc}"
            )
            return {}

    # ========================================================================
    # 平台 API 调用
    # ========================================================================

    async def _call_search_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用搜索 API。"""
        variables = {
            "keyword": task.keyword or "",
            "pcursor": "",
            "page": "search",
            "searchSessionId": "",
        }

        data = await self._call_graphql(
            "visionSearchPhoto",
            self._GQL_SEARCH,
            variables,
            cookie_dict,
        )

        # 快手 GraphQL 返回结构：{ visionSearchPhoto: { feeds: [...] } }
        search_data = data.get("visionSearchPhoto", {}) or {}
        return search_data.get("feeds", []) or []

    async def _call_detail_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> dict[str, Any] | None:
        """调用视频详情 API。"""
        variables = {
            "photoId": task.platform_note_id or "",
            "page": "search",
        }

        data = await self._call_graphql(
            "visionVideoDetail",
            self._GQL_VIDEO_DETAIL,
            variables,
            cookie_dict,
        )

        detail_data = data.get("visionVideoDetail", {}) or {}
        return detail_data or None

    async def _call_creator_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用创作者主页 API。"""
        variables = {
            "userId": task.creator_id or "",
            "pcursor": "",
            "page": "profile",
        }

        data = await self._call_graphql(
            "visionProfilePhotoList",
            self._GQL_CREATOR_PROFILE,
            variables,
            cookie_dict,
        )

        creator_data = data.get("visionProfilePhotoList", {}) or {}
        return creator_data.get("feeds", []) or []

    async def _call_comments_api(
        self, task: CrawlTask, cookie_dict: dict[str, str]
    ) -> list[dict[str, Any]]:
        """调用评论 API（REST V2）。"""
        data = {
            "photoId": task.platform_note_id or "",
            "pcursor": "",
        }

        result = await self._call_rest_v2(
            "/rest/v/photo/comment/list",
            data,
            cookie_dict,
        )

        # V2 API 返回结构：{ rootCommentsV2: [...] }
        return result.get("rootCommentsV2", []) or []

    # ========================================================================
    # 数据映射
    # ========================================================================

    def _normalize_to_crawl_result(
        self, raw: dict[str, Any], crawl_type: str
    ) -> CrawlResult:
        """将快手原始JSON映射为统一CrawlResult。"""
        photo = raw.get("photo", {}) or raw
        author = raw.get("author", {}) or {}

        photo_id = photo.get("id", "") or photo.get("photoId", "") or ""
        caption = photo.get("caption", "") or photo.get("text", "") or ""

        return CrawlResult(
            platform=self.platform,
            crawl_type=crawl_type,
            platform_note_id=str(photo_id),
            title=caption[:50] if caption else "",
            content=caption,
            author_name=author.get("name", "") or author.get("userName", "") or "",
            author_id=str(author.get("id", "") or author.get("userId", "") or ""),
            like_count=int(photo.get("likeCount", 0) or 0),
            comment_count=int(photo.get("commentCount", 0) or 0),
            share_count=0,  # 快手 GraphQL 不返回 shareCount
            collect_count=0,
            play_count=int(photo.get("viewCount", 0) or 0),
            publish_time=str(photo.get("timestamp", "") or ""),
            raw_json=raw,
        )
