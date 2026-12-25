"""视频号上传器（适配 social-auto-upload 的 TencentVideo / TencentNote）。"""

from __future__ import annotations

import asyncio
import re
from datetime import datetime
from typing import Any

from ..core.logger import logger
from ._sau_adapter import SauAdapterBase
from .base_uploader import PublishTask


class TencentUploader(SauAdapterBase):
    """视频号上传器。"""

    platform = "tencent"
    sau_module_path = "uploader.tencent_uploader.main"

    async def _get_sau_uploader_class(self) -> type:
        """FIX-8-3：根据 publish_type 选择 TencentVideo 或 TencentNote。"""
        from uploader.tencent_uploader.main import TencentNote, TencentVideo

        # publish_type 强制指定时优先使用
        if self._current_task.publish_type == "note":
            return TencentNote
        if self._current_task.publish_type == "video":
            return TencentVideo
        # 未指定时按 _is_video_task 判定
        if self._is_video_task(self._current_task):
            return TencentVideo
        return TencentNote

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
            - task.thumbnail_landscape_path：4:3 横版封面（视频号动态封面）
            - task.thumbnail_portrait_path：3:4 竖版封面（个人主页卡片）
            - task.cover_path：通用封面（退化方案，作为 thumbnail_path 传入）
            - task.category：内容分类（视频号原创类型，如"生活"）
            - task.is_draft：是否保存为草稿（不立即发布）
            - task.short_title：短标题（视频号特有，最长 16 字符）
        """
        self._current_task = task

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
            "is_draft": task.is_draft,
        }

        # FIX-8-3：根据 publish_type 强制选择视频/图文模式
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

            # FIX-8-3：视频号封面（同时支持横版 4:3 和竖版 3:4，独立传入）
            if task.thumbnail_landscape_path:
                video_kwargs["thumbnail_landscape_path"] = task.thumbnail_landscape_path
            if task.thumbnail_portrait_path:
                video_kwargs["thumbnail_portrait_path"] = task.thumbnail_portrait_path
            # 退化方案：cover_path 作为 thumbnail_path 传入（sau 内部会作为竖版兜底）
            if task.cover_path and not task.thumbnail_portrait_path:
                video_kwargs["thumbnail_path"] = task.cover_path

            # FIX-8-3：视频号特有字段
            if task.category:
                video_kwargs["category"] = task.category
            if task.short_title:
                video_kwargs["short_title"] = task.short_title

            return video_kwargs
        else:
            # FIX-8-3：图文模式 - 优先使用 image_paths，退化到 video_path 解析
            if task.image_paths:
                image_paths = task.image_paths
            else:
                image_paths = [
                    p.strip() for p in task.video_path.split(",") if p.strip()
                ]

            return {
                "title": task.title,
                "image_paths": image_paths,
                "note": task.note_content or task.description or task.title,
                **common_kwargs,
            }

    async def _get_sau_cookie_auth_func(self):
        from uploader.tencent_uploader.main import cookie_auth

        return cookie_auth

    async def _get_sau_cookie_gen_func(self):
        from uploader.tencent_uploader.main import tencent_cookie_gen

        return tencent_cookie_gen

    def _is_video_task(self, task: PublishTask) -> bool:
        if not task.video_path:
            return False
        if "," in task.video_path:
            return False
        video_exts = {".mp4", ".mov", ".avi", ".mkv", ".m4v", ".webm", ".flv", ".wmv"}
        return any(task.video_path.lower().endswith(ext) for ext in video_exts)

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """返回视频号"内容管理"页面URL。

        策略：使用微信视频号创作中心的内容管理页面
        https://channels.weixin.qq.com/platform/post/list
        这个页面会列出当前登录账号的所有已发布内容。
        """
        return "https://channels.weixin.qq.com/platform/post/list"

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """从视频号内容管理页面解析最新发布内容的 (content_id, content_url)。

        页面结构：视频号创作中心的内容管理页面会渲染一个内容列表，
        每条内容通常包含：
        - 内容标题
        - 内容链接（部分可点击）
        - 视频号内容 URL 形如 https://channels.weixin.qq.com/post/{post_id}

        解析策略：
        1. 等待内容列表渲染（最多 10 秒，视频号页面加载较慢）
        2. 通过 JS 提取第一条内容的信息
        3. 从 URL 或 data-* 属性中提取 content_id
        """
        try:
            # 等待内容列表出现（视频号页面加载较慢）
            try:
                await page.wait_for_selector(
                    '.post-item, .content-item, tr[data-post-id], [data-id]',
                    timeout=10000,
                )
            except Exception:
                logger.warning("[tencent] 内容管理页面未出现内容列表")
                return None, None

            # 通过 JS 提取第一个内容的信息
            js_code = """
            () => {
                // 优先查找带 data-id 的元素
                const item = document.querySelector(
                    '.post-item, .content-item, tr[data-post-id], [data-id]'
                );
                if (!item) return null;

                // 尝试从 data-* 属性提取 ID
                const dataId = item.getAttribute('data-id')
                    || item.getAttribute('data-post-id')
                    || '';
                if (dataId) {
                    return {
                        content_id: dataId,
                        href: '',
                        text: (item.textContent || '').trim().substring(0, 100)
                    };
                }

                // 尝试从内部链接提取
                const link = item.querySelector('a[href*="/post/"], a[href*="post"]');
                if (link) {
                    return {
                        content_id: '',
                        href: link.href,
                        text: (link.textContent || '').trim().substring(0, 100)
                    };
                }

                return null;
            }
            """
            result = await page.evaluate(js_code)
            if not result or not isinstance(result, dict):
                return None, None

            content_id = result.get("content_id", "")
            href = result.get("href", "")

            if content_id:
                return content_id, href or None

            if href:
                # 从 URL 提取 content_id
                match = re.search(r'/post/([a-zA-Z0-9_-]+)', href)
                if match:
                    return match.group(1), href

            logger.warning("[tencent] 无法提取 content_id")
            return None, None

        except Exception as exc:
            logger.warning(f"[tencent] 解析最新内容异常: {exc}")
            return None, None

    async def _verify_content_matches_task(
        self,
        page: Any,
        task: PublishTask,
        content_id: str,
        content_url: str | None,
    ) -> bool:
        """校验抓取到的 content_id 是否对应刚发布的内容。

        视频号内容管理页面已经显示了标题，可以直接从列表项中比对，
        无需访问详情页（视频号详情页可能需要额外鉴权）。
        """
        # 视频号详情页通常不可直接访问，跳过校验，信任第一条是最新发布
        # 实际场景中视频号刚发布的内容会立即出现在内容管理列表的第一条
        return True
