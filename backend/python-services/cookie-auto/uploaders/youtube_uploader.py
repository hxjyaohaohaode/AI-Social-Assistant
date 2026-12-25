"""YouTube 上传器（适配 social-auto-upload 的 YouTubeVideo）。

设计要点：
- 复用 sau 的 YouTubeVideo 完整上传逻辑（Chromium 浏览器自动化）
- 复用 sau 的 cookie_auth / youtube_cookie_gen / youtube_setup
- 通过 SauAdapterBase 适配到 BaseUploader 接口
- 仅支持视频模式（YouTube 不支持图文）
- 支持定时发布（publish_date 字段，sau 通过 visibility 控制）
- 支持 playlist（播放列表）和 visibility（可见性）
- 支持自定义缩略图（thumbnail_path）
- 标签通过 tags 字段传入

为何不用 YouTube Data API：
    未通过 Google 合规审核的 API 项目上传的视频会被强制锁为私享、
    无法改公开，对个人/单频道不实用。浏览器自动化没有此限制，
    可直接发布公开视频，也与本项目其它平台的 cookie 方案一致。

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


class YoutubeUploader(SauAdapterBase):
    """YouTube 上传器。

    特性：
        - 浏览器：Chromium（channel="chrome"，sau 原实现）
        - 上传入口：https://www.youtube.com/upload
        - 登录方式：交互式浏览器登录（Google 账号），无二维码
        - 支持定时发布（通过 visibility 控制，非真正定时）
        - 支持 playlist（播放列表，连载/系列追更）
        - 支持 visibility（public/unlisted/private）
        - 支持自定义缩略图（thumbnail_path）
        - 标签：通过 tags 字段传入，在"显示更多"里填写
        - 内容ID提取：从上传完成后的页面提取 video_url
    """

    platform = "youtube"
    sau_module_path = "uploader.youtube_uploader.main"

    async def _get_sau_uploader_class(self) -> type:
        from uploader.youtube_uploader.main import YouTubeVideo

        return YouTubeVideo

    async def _build_sau_uploader_kwargs(
        self,
        task: PublishTask,
        account_file: str,
    ) -> dict[str, Any]:
        """构建 sau uploader 构造参数。

        YouTubeVideo 接受的参数：
            - title: 视频标题（最多 100 字符）
            - file_path: 视频文件路径
            - tags: 标签列表（逗号分隔填写到标签输入框）
            - account_file: Cookie 文件路径
            - description: 视频简介
            - thumbnail_path: 自定义缩略图路径
            - playlist: 播放列表名称
            - visibility: 可见性（public/unlisted/private）
            - debug: 调试模式
            - headless: 无头模式

        FIX-8：对接 PublishTask 扩展字段（visibility/playlist/thumbnail_landscape_path）
        """
        self._current_task = task

        # 优先使用 thumbnail_landscape_path（YouTube 横版缩略图 16:9）
        # 退化到 cover_path（统一封面字段）
        thumbnail_path = task.thumbnail_landscape_path or task.cover_path

        return {
            "title": task.title[:100],  # YouTube 标题上限 100 字符
            "file_path": task.video_path,
            "tags": task.tags or [],
            "account_file": account_file,
            "description": task.description or task.title,
            "thumbnail_path": thumbnail_path,
            "playlist": task.playlist,  # FIX-8: 播放列表
            "visibility": task.visibility or "public",  # FIX-8: 可见性
            "headless": True,  # 子系统强制无头模式
        }

    async def _get_sau_cookie_auth_func(self):
        from uploader.youtube_uploader.main import cookie_auth

        return cookie_auth

    async def _get_sau_cookie_gen_func(self):
        """YouTube 登录函数（交互式浏览器登录，无二维码）。

        YouTube 不支持扫码登录，必须用户在浏览器中手动登录 Google 账号。
        cookie_gen_func 接受 qrcode_callback 但实际不调用（YouTube 无二维码）。
        """
        from uploader.youtube_uploader.main import youtube_cookie_gen

        async def youtube_cookie_gen_wrapper(
            account_file: str,
            qrcode_callback=None,
            **kwargs,
        ):
            # YouTube 不支持二维码登录，qrcode_callback 不调用
            result = await youtube_cookie_gen(account_file, headless=False)
            return result

        return youtube_cookie_gen_wrapper

    def _is_video_task(self, task: PublishTask) -> bool:
        """YouTube 仅支持视频，不支持图文。"""
        return True

    # ========================================================================
    # P2-1：闭合数据环（上传后抓取 content_id）
    # ========================================================================

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """返回 YouTube Studio 内容管理页面URL。

        策略：使用 YouTube Studio 的内容页面
        https://studio.youtube.com/videos
        这个页面会列出当前登录频道的所有已发布视频
        """
        return "https://studio.youtube.com/videos"

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """从 YouTube Studio 解析最新发布内容的 (video_id, content_url)。

        页面结构：YouTube Studio 内容页面会列出当前频道的所有视频，
        每条视频包含：
        - 视频标题（可点击跳转到详情页）
        - 视频链接形如 https://www.youtube.com/watch?v={video_id}

        解析策略：
        1. 等待视频列表渲染（最多 15 秒，YouTube Studio 加载较慢）
        2. 通过 JS 提取第一条视频的链接
        3. 从链接中提取 video_id 作为 content_id
        """
        try:
            # 等待视频列表出现（YouTube Studio 加载较慢）
            try:
                await page.wait_for_selector(
                    'a[href*="watch?v="], a[href*="youtu.be/"]',
                    timeout=15000,
                )
            except Exception:
                logger.warning("[youtube] YouTube Studio 页面未出现视频列表")
                return None, None

            # 通过 JS 提取第一个视频链接
            js_code = """
            () => {
                const link = document.querySelector(
                    'a[href*="watch?v="], a[href*="youtu.be/"]'
                );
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
            # 形如：https://www.youtube.com/watch?v=dQw4w9WgXcQ
            #       https://youtu.be/dQw4w9WgXcQ
            match = re.search(r'(?:watch\?v=|youtu\.be/)([\w-]{11})', href)
            if not match:
                logger.warning(f"[youtube] 无法从 URL 提取 video_id: {href}")
                return None, None

            content_id = match.group(1)
            return content_id, href

        except Exception as exc:
            logger.warning(f"[youtube] 解析最新内容异常: {exc}")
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
            return True

        try:
            await page.goto(content_url, wait_until="domcontentloaded", timeout=15000)
            await asyncio.sleep(2)

            # 提取页面标题
            js_code = """
            () => {
                const titleEl = document.querySelector(
                    'h1.ytd-watch-metadata yt-formatted-string, ' +
                    'h1.title.style-scope.ytd-video-primary-info-renderer, ' +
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
            # YouTube 标题通常带 " - YouTube" 后缀，去除后比对
            page_title_clean = re.sub(r'\s*-\s*YouTube\s*$', '', page_title)
            similarity = self._title_similarity(task.title, page_title_clean)
            logger.info(
                f"[youtube] 标题相似度校验: task_title={task.title[:30]} "
                f"page_title={page_title_clean[:30]} similarity={similarity:.2f}"
            )
            return similarity >= 0.3

        except Exception as exc:
            logger.warning(f"[youtube] 校验内容匹配异常: {exc}")
            return True
