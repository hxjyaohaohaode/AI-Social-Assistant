"""TikTok 上传器（适配 social-auto-upload 的 TiktokVideo）。

设计要点：
- 复用 sau 的 TiktokVideo 完整上传逻辑（Firefox 浏览器自动化）
- 复用 sau 的 cookie_auth / tiktok_setup / get_tiktok_cookie
- 通过 SauAdapterBase 适配到 BaseUploader 接口
- 仅支持视频模式（TikTok 不支持图文）
- 支持定时发布（publish_date 字段）
- 标签通过 #tag 形式插入到标题后

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import asyncio
import re
from datetime import datetime
from typing import Any

from ..core.logger import logger
from ._sau_adapter import SauAdapterBase
from .base_uploader import PublishResult, PublishTask


class TiktokUploader(SauAdapterBase):
    """TikTok 上传器。

    特性：
        - 浏览器：Firefox（sau 原实现）
        - 上传入口：https://www.tiktok.com/creator-center/upload
        - 登录方式：交互式浏览器登录（Google 账号），无二维码
        - 支持定时发布（publish_date）
        - 标签：以 #tag 形式追加到标题后
        - 内容ID提取：访问 TikTok Studio 内容管理页面
    """

    platform = "tiktok"
    sau_module_path = "uploader.tk_uploader.main"

    async def _get_sau_uploader_class(self) -> type:
        from uploader.tk_uploader.main import TiktokVideo

        return TiktokVideo

    async def _build_sau_uploader_kwargs(
        self,
        task: PublishTask,
        account_file: str,
    ) -> dict[str, Any]:
        """构建 sau uploader 构造参数。

        TiktokVideo 接受的参数：
            - title: 视频标题
            - file_path: 视频文件路径
            - tags: 标签列表（以 # 形式追加）
            - publish_date: 定时发布时间（datetime 或 0）
            - account_file: Cookie 文件路径
        """
        self._current_task = task

        # 解析定时发布
        publish_date: datetime | int = 0
        if task.scheduled_at:
            try:
                publish_date = datetime.fromisoformat(task.scheduled_at)
            except ValueError:
                publish_date = 0

        return {
            "title": task.title,
            "file_path": task.video_path,
            "tags": task.tags or [],
            "publish_date": publish_date,
            "account_file": account_file,
        }

    async def _get_sau_cookie_auth_func(self):
        from uploader.tk_uploader.main import cookie_auth

        return cookie_auth

    async def _get_sau_cookie_gen_func(self):
        """TikTok 登录函数（交互式浏览器登录，无二维码）。

        TikTok 不支持扫码登录，必须用户在浏览器中手动登录 Google 账号。
        cookie_gen_func 接受 qrcode_callback 但实际不调用（TikTok 无二维码）。
        """
        from uploader.tk_uploader.main import get_tiktok_cookie

        async def tiktok_cookie_gen_wrapper(
            account_file: str,
            qrcode_callback=None,
            **kwargs,
        ):
            # TikTok 不支持二维码登录，qrcode_callback 不调用
            # 直接调用 sau 的 get_tiktok_cookie（会打开浏览器让用户登录）
            await get_tiktok_cookie(account_file)

            # 检查 cookie 文件是否生成
            from pathlib import Path

            if Path(account_file).exists():
                return {
                    "success": True,
                    "status": "logged_in",
                    "message": "TikTok 登录成功（交互式浏览器登录）",
                    "account_file": account_file,
                }
            return {
                "success": False,
                "status": "failed",
                "message": "TikTok 登录失败或超时",
                "account_file": account_file,
            }

        return tiktok_cookie_gen_wrapper

    def _is_video_task(self, task: PublishTask) -> bool:
        """TikTok 仅支持视频，不支持图文。"""
        return True

    # ========================================================================
    # P2-1：闭合数据环（上传后抓取 content_id）
    # ========================================================================

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """返回 TikTok 创作者中心内容管理页面URL。

        策略：使用 TikTok Studio 的内容管理页面
        https://www.tiktok.com/creator-center/upload
        发布后会重定向到内容列表页面
        """
        return "https://www.tiktok.com/creator-center?lang=en"

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """从 TikTok 创作者中心解析最新发布内容的 (content_id, content_url)。

        页面结构：创作者中心会列出当前账号的所有已发布视频，
        每条视频卡片包含：
        - 视频缩略图（可点击跳转到详情页）
        - 视频链接形如 https://www.tiktok.com/@{username}/video/{video_id}

        解析策略：
        1. 等待视频列表渲染（最多 10 秒）
        2. 通过 JS 提取第一条视频的链接
        3. 从链接中提取 video_id 作为 content_id
        """
        try:
            # 等待视频列表出现（TikTok 创作者中心加载较慢）
            try:
                await page.wait_for_selector(
                    'a[href*="/video/"], a[href*="@"]',
                    timeout=10000,
                )
            except Exception:
                logger.warning("[tiktok] 创作者中心页面未出现视频列表")
                return None, None

            # 通过 JS 提取第一个视频链接
            js_code = """
            () => {
                // 优先匹配 /video/{id} 链接
                const link = document.querySelector('a[href*="/video/"]');
                if (!link) return null;
                return {
                    href: link.href,
                    text: (link.textContent || '').trim().substring(0, 100)
                };
            }
            """
            result = await page.evaluate(js_code)
            if not result or not isinstance(result, dict):
                return None, None

            href = result.get("href", "")
            if not href:
                return None, None

            # 从 URL 提取 video_id
            # 形如：https://www.tiktok.com/@username/video/7234567890123456789
            match = re.search(r'/video/(\d+)', href)
            if not match:
                logger.warning(f"[tiktok] 无法从 URL 提取 video_id: {href}")
                return None, None

            content_id = match.group(1)
            return content_id, href

        except Exception as exc:
            logger.warning(f"[tiktok] 解析最新内容异常: {exc}")
            return None, None

    async def _verify_content_matches_task(
        self,
        page: Any,
        task: PublishTask,
        content_id: str,
        content_url: str | None,
    ) -> bool:
        """校验抓取到的 video_id 是否对应刚发布的内容。

        策略：
        1. 访问 content_url 详情页
        2. 提取页面上的标题
        3. 与 task.title 做相似度比对（Jaccard bigram 相似度 > 0.3 视为匹配）
        """
        if not content_url:
            return True  # 无 URL 时跳过校验，信任第一条

        try:
            await page.goto(content_url, wait_until="domcontentloaded", timeout=15000)
            await asyncio.sleep(2)

            # 提取页面标题（TikTok 视频页面的描述通常在特定元素中）
            js_code = """
            () => {
                const titleEl = document.querySelector(
                    'h1[data-e2e="video-desc"], ' +
                    '.video-info-detail .title, ' +
                    'div[data-e2e="video-desc"], ' +
                    'meta[property="og:title"]'
                );
                if (titleEl) {
                    return titleEl.textContent || titleEl.getAttribute('content') || '';
                }
                return document.title || '';
            }
            """
            page_title = await page.evaluate(js_code)
            if not page_title:
                return True

            page_title = str(page_title).strip()
            similarity = self._title_similarity(task.title, page_title)
            logger.info(
                f"[tiktok] 标题相似度校验: task_title={task.title[:30]} "
                f"page_title={page_title[:30]} similarity={similarity:.2f}"
            )
            return similarity >= 0.3

        except Exception as exc:
            logger.warning(f"[tiktok] 校验内容匹配异常: {exc}")
            return True  # 异常时信任
