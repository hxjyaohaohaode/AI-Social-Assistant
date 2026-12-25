"""快手上传器（适配 social-auto-upload 的 ks_uploader）。"""

from __future__ import annotations

import asyncio
import re
from datetime import datetime
from typing import Any

from ..core.logger import logger
from ._sau_adapter import SauAdapterBase
from .base_uploader import PublishTask


class KuaishouUploader(SauAdapterBase):
    """快手上传器。"""

    platform = "kuaishou"
    sau_module_path = "uploader.ks_uploader.main"

    async def _get_sau_uploader_class(self) -> type:
        """FIX-8-3：根据 publish_type 选择 KSVideo 或 KSNote。"""
        from uploader.ks_uploader.main import KSNote, KSVideo

        if self._current_task.publish_type == "note":
            return KSNote
        if self._current_task.publish_type == "video":
            return KSVideo
        # 未指定时按 _is_video_task 判定
        if self._is_video_task(self._current_task):
            return KSVideo
        return KSNote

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
            - task.thumbnail_landscape_path：横版封面（快手以横版为主）
            - task.thumbnail_portrait_path：竖版封面（退化方案）
            - task.cover_path：通用封面（最终退化方案）
            - task.description：视频模式作为 desc 字段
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

            # FIX-8-3：封面（快手以横版为主，退化竖版，再退化通用封面）
            cover = (
                task.thumbnail_landscape_path
                or task.thumbnail_portrait_path
                or task.cover_path
            )
            if cover:
                video_kwargs["thumbnail_path"] = cover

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

    def _is_video_task(self, task: PublishTask) -> bool:
        """判定任务是否为视频模式（用于 publish_type 未指定时的退化判定）。

        判定逻辑：
            - 无 video_path：False（必须依赖 image_paths）
            - video_path 含逗号：False（多路径视为图文模式）
            - video_path 后缀为视频格式：True
            - 否则：False
        """
        if not task.video_path:
            return False
        if "," in task.video_path:
            return False
        video_exts = {".mp4", ".mov", ".avi", ".mkv", ".m4v", ".webm", ".flv", ".wmv"}
        return any(task.video_path.lower().endswith(ext) for ext in video_exts)

    async def _get_sau_cookie_auth_func(self):
        async def ks_cookie_auth(account_file: str) -> bool:
            try:
                from pathlib import Path

                from patchright.async_api import async_playwright

                if not Path(account_file).exists():
                    return False

                async with async_playwright() as playwright:
                    browser = await playwright.chromium.launch(headless=True)
                    try:
                        context = await browser.new_context(storage_state=account_file)
                        page = await context.new_page()
                        await page.goto("https://cp.kuaishou.com/article/publish/video", wait_until="domcontentloaded", timeout=30000)
                        await page.wait_for_timeout(2000)
                        if "login" in page.url.lower():
                            return False
                        return True
                    finally:
                        await browser.close()
            except Exception:
                return False

        return ks_cookie_auth

    async def _get_sau_cookie_gen_func(self):
        async def ks_cookie_gen(account_file: str, qrcode_callback=None, **kwargs):
            try:
                from patchright.async_api import async_playwright

                from utils.base_social_media import set_init_script
                from utils.login_qrcode import build_login_qrcode_path, save_data_url_image

                async with async_playwright() as playwright:
                    browser = await playwright.chromium.launch(headless=False)
                    context = await browser.new_context()
                    context = await set_init_script(context)
                    page = await context.new_page()
                    await page.goto("https://cp.kuaishou.com/article/publish/video")

                    try:
                        qr_img = page.locator('img[src^="data:image"], img.qrcode').first
                        await qr_img.wait_for(state="visible", timeout=30000)
                        qr_src = await qr_img.get_attribute("src")
                        if qr_src and qrcode_callback:
                            await qrcode_callback({
                                "image_data_url": qr_src,
                                "image_path": str(save_data_url_image(
                                    qr_src,
                                    build_login_qrcode_path(account_file, suffix="ks_login"),
                                )),
                            })
                    except Exception:
                        pass

                    await page.wait_for_url("https://cp.kuaishou.com/article/publish/video", timeout=300000)
                    await page.wait_for_timeout(2000)
                    await context.storage_state(path=account_file)
                    await browser.close()

                    return {"success": True, "status": "success", "message": "快手扫码登录成功", "account_file": account_file}
            except Exception as exc:
                return {"success": False, "status": "failed", "message": str(exc), "account_file": account_file}

        return ks_cookie_gen

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """返回快手"内容管理"页面URL。

        策略：使用快手创作中心的内容管理页面
        https://cp.kuaishou.com/article/list
        这个页面会列出当前登录账号的所有已发布视频。
        """
        return "https://cp.kuaishou.com/article/list"

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """从快手内容管理页面解析最新发布内容的 (video_id, content_url)。

        页面结构：内容管理页面会渲染一个视频列表，每条视频包含：
        - 视频标题（可点击跳转到详情页）
        - 视频链接形如 https://www.kuaishou.com/short-video/{video_id}
          或 https://www.kuaishou.com/profile/{uid}/{video_id}

        解析策略：
        1. 等待视频列表渲染（最多 8 秒）
        2. 通过 JS 提取第一条视频的链接
        3. 从链接中提取 video_id 作为 content_id
        """
        try:
            # 等待视频列表出现
            try:
                await page.wait_for_selector(
                    'a[href*="/short-video/"], a[href*="/profile/"]',
                    timeout=8000,
                )
            except Exception:
                logger.warning("[kuaishou] 内容管理页面未出现视频列表")
                return None, None

            # 通过 JS 提取第一个视频链接
            js_code = """
            () => {
                // 优先匹配 short-video 链接
                let link = document.querySelector('a[href*="/short-video/"]');
                if (!link) {
                    link = document.querySelector('a[href*="/profile/"]');
                }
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
            # 形如：https://www.kuaishou.com/short-video/3x abcdefghij
            #       https://www.kuaishou.com/profile/{uid}/{video_id}
            match = re.search(r'/short-video/([a-zA-Z0-9]+)', href)
            if not match:
                # 尝试 profile 链接格式
                match = re.search(r'/profile/[^/]+/([a-zA-Z0-9]+)', href)
            if not match:
                logger.warning(f"[kuaishou] 无法从 URL 提取 video_id: {href}")
                return None, None

            video_id = match.group(1)
            return video_id, href

        except Exception as exc:
            logger.warning(f"[kuaishou] 解析最新内容异常: {exc}")
            return None, None

    async def _verify_content_matches_task(
        self,
        page: Any,
        task: PublishTask,
        content_id: str,
        content_url: str | None,
    ) -> bool:
        """校验抓取到的 video_id 是否对应刚发布的内容。"""
        if not content_url:
            return True

        try:
            await page.goto(content_url, wait_until="domcontentloaded", timeout=10000)
            await asyncio.sleep(1)

            js_code = """
            () => {
                const titleEl = document.querySelector(
                    '.video-info .title, h1.video-title, meta[property="og:title"]'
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
                f"[kuaishou] 标题相似度校验: task_title={task.title[:30]} "
                f"page_title={page_title[:30]} similarity={similarity:.2f}"
            )
            return similarity >= 0.3

        except Exception as exc:
            logger.warning(f"[kuaishou] 校验内容匹配异常: {exc}")
            return True
