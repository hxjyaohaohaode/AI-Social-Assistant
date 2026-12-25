"""抖音上传器（适配 social-auto-upload 的 DouYinVideo / DouYinNote）。

设计要点：
- 复用 sau 的 DouYinVideo / DouYinNote 完整上传逻辑
- 复用 sau 的 cookie_auth / douyin_cookie_gen / douyin_setup
- 通过 SauAdapterBase 适配到 BaseUploader 接口
- 支持视频模式和图文模式（根据 task.video_path 后缀判断）
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any

from ..core.logger import logger
from ._sau_adapter import SauAdapterBase
from .base_uploader import PublishResult, PublishTask


class DouyinUploader(SauAdapterBase):
    """抖音上传器。"""

    platform = "douyin"
    sau_module_path = "uploader.douyin_uploader.main"

    async def _get_sau_uploader_class(self) -> type:
        """根据任务类型返回 DouYinVideo 或 DouYinNote。"""
        from uploader.douyin_uploader.main import DouYinNote, DouYinVideo

        # 简单判定：视频文件用 DouYinVideo，否则用 DouYinNote
        # 实际上图文模式需要 image_paths，由 _build_sau_uploader_kwargs 处理
        if self._is_video_task(self._current_task):
            return DouYinVideo
        return DouYinNote

    async def _build_sau_uploader_kwargs(
        self,
        task: PublishTask,
        account_file: str,
    ) -> dict[str, Any]:
        """构建 sau uploader 构造参数。

        FIX-8-3：对接 PublishTask 扩展字段：
            - task.publish_type：'video' 或 'note'，覆盖默认判定
            - task.image_paths：图文模式图片路径列表（优先于 video_path 解析）
            - task.note_content：图文模式笔记正文（优先于 description）
            - task.bgm：抖音图文模式 BGM 音乐名
            - task.product_link：抖音商品链接
            - task.product_title：抖音商品标题
            - task.declaration：抖音声明选项（如"包含商业推广"）
            - task.thumbnail_landscape_path：横版封面
            - task.thumbnail_portrait_path：竖版封面
            - task.cover_path：通用封面（退化方案）
        """
        self._current_task = task  # 供 _get_sau_uploader_class 使用

        # 解析定时发布
        publish_date: datetime | int = 0
        if task.scheduled_at:
            try:
                publish_date = datetime.fromisoformat(task.scheduled_at)
            except ValueError:
                publish_date = 0

        publish_strategy = "scheduled" if publish_date else "immediate"

        common_kwargs: dict[str, Any] = {
            "tags": task.tags or [],
            "publish_date": publish_date,
            "account_file": account_file,
            "publish_strategy": publish_strategy,
        }

        # FIX-8-3：根据 publish_type 强制选择视频/图文模式
        # 若未指定 publish_type，回退到 _is_video_task 判定
        if task.publish_type == "note":
            is_video = False
        elif task.publish_type == "video":
            is_video = True
        else:
            is_video = self._is_video_task(task)

        if is_video:
            video_kwargs: dict[str, Any] = {
                "title": task.title,
                "file_path": task.video_path,
                "desc": task.description or task.title,
                **common_kwargs,
            }
            # FIX-8-3：封面（优先横版，退化竖版，再退化通用封面）
            cover = (
                task.thumbnail_landscape_path
                or task.thumbnail_portrait_path
                or task.cover_path
            )
            if cover:
                video_kwargs["cover_path"] = cover

            # FIX-8-3：抖音商品链接与声明
            # 注意：sau 原生 DouYinVideo 可能不支持这些参数，
            # 这里通过扩展字段传递，sau 侧通过 **kwargs 忽略未识别字段
            if task.product_link:
                video_kwargs["product_link"] = task.product_link
            if task.product_title:
                video_kwargs["product_title"] = task.product_title
            if task.declaration:
                video_kwargs["declaration"] = task.declaration

            return video_kwargs
        else:
            # FIX-8-3：图文模式 - 优先使用 image_paths，退化到 video_path 解析
            if task.image_paths:
                image_paths = task.image_paths
            else:
                image_paths = [
                    p.strip() for p in task.video_path.split(",") if p.strip()
                ]

            note_kwargs: dict[str, Any] = {
                "image_paths": image_paths,
                "note": task.note_content or task.description or task.title,
                "title": task.title,
                **common_kwargs,
            }

            # FIX-8-3：抖音图文 BGM
            if task.bgm:
                note_kwargs["bgm"] = task.bgm

            return note_kwargs

    async def _get_sau_cookie_auth_func(self):
        from uploader.douyin_uploader.main import cookie_auth

        return cookie_auth

    async def _get_sau_cookie_gen_func(self):
        from uploader.douyin_uploader.main import douyin_cookie_gen

        return douyin_cookie_gen

    def _is_video_task(self, task: PublishTask) -> bool:
        """判断是否为视频任务（vs 图文）。"""
        if not task.video_path:
            return False
        # 多个路径 → 图文
        if "," in task.video_path:
            return False
        # 视频扩展名
        video_exts = {".mp4", ".mov", ".avi", ".mkv", ".m4v", ".webm", ".flv", ".wmv"}
        return any(task.video_path.lower().endswith(ext) for ext in video_exts)

    # ========================================================================
    # P2-1：闭合数据环（上传后抓取 content_id）
    # ========================================================================

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """返回抖音"内容管理"页面URL（含已发布内容列表）。

        策略：使用抖音创作者中心的内容管理页面
        https://creator.douyin.com/creator-matrix/content/manage
        这个页面会列出当前登录账号的所有已发布内容，第一条即最新发布。
        """
        return "https://creator.douyin.com/creator-matrix/content/manage"

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """从抖音内容管理页面解析最新发布内容的 (content_id, content_url)。

        页面结构：内容管理页面会渲染一个内容列表，每条内容卡片包含：
        - 内容标题（可点击跳转到详情页）
        - 内容链接形如 https://www.douyin.com/video/{aweme_id} 或 https://www.douyin.com/note/{note_id}

        解析策略：
        1. 等待内容列表渲染（最多 8 秒）
        2. 通过 JS 提取第一条内容的链接
        3. 从链接中提取 aweme_id / note_id 作为 content_id
        """
        import re

        try:
            # 等待内容列表出现（最多 8 秒）
            try:
                await page.wait_for_selector(
                    'a[href*="/video/"], a[href*="/note/"]',
                    timeout=8000,
                )
            except Exception:
                logger.warning("[douyin] 内容管理页面未出现内容列表")
                return None, None

            # 通过 JS 提取第一个内容链接
            js_code = """
            () => {
                const link = document.querySelector('a[href*="/video/"], a[href*="/note/"]');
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

            # 从 URL 提取 content_id
            # 形如：https://www.douyin.com/video/7234567890123456789
            #       https://www.douyin.com/note/7234567890123456789
            match = re.search(r'/(?:video|note)/(\d+)', href)
            if not match:
                logger.warning(f"[douyin] 无法从 URL 提取 content_id: {href}")
                return None, None

            content_id = match.group(1)
            return content_id, href

        except Exception as exc:
            logger.warning(f"[douyin] 解析最新内容异常: {exc}")
            return None, None

    async def _verify_content_matches_task(
        self,
        page: Any,
        task: PublishTask,
        content_id: str,
        content_url: str | None,
    ) -> bool:
        """校验抓取到的 content_id 是否对应刚发布的内容。

        策略：
        1. 访问 content_url 详情页
        2. 提取页面上的标题
        3. 与 task.title 做相似度比对（Jaccard bigram 相似度 > 0.3 视为匹配）
        """
        if not content_url:
            return True  # 无 URL 时跳过校验，信任第一条

        try:
            await page.goto(content_url, wait_until="domcontentloaded", timeout=10000)
            await asyncio.sleep(1)

            # 提取页面标题
            js_code = """
            () => {
                // 抖音视频页面的标题通常在特定元素中
                const titleEl = document.querySelector(
                    '[data-e2e="video-desc"] h1, ' +
                    '.video-info-detail .title, ' +
                    'h1[data-e2e="video-desc"], ' +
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
                f"[douyin] 标题相似度校验: task_title={task.title[:30]} "
                f"page_title={page_title[:30]} similarity={similarity:.2f}"
            )
            return similarity >= 0.3

        except Exception as exc:
            logger.warning(f"[douyin] 校验内容匹配异常: {exc}")
            return True  # 异常时信任
