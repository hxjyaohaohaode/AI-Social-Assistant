"""小红书上传器（适配 social-auto-upload 的 xiaohongshu_uploader）。"""

from __future__ import annotations

import asyncio
import re
from datetime import datetime
from typing import Any

from ..core.logger import logger
from ._sau_adapter import SauAdapterBase
from .base_uploader import PublishTask


class XhsUploader(SauAdapterBase):
    """小红书上传器。"""

    platform = "xhs"
    sau_module_path = "uploader.xiaohongshu_uploader.main"

    async def _get_sau_uploader_class(self) -> type:
        """FIX-8-3：根据 publish_type 选择 XiaoHongShuVideo 或图文笔记上传器。"""
        # 小红书 sau 实现的 XiaoHongShuVideo 同时支持视频和图文
        # 这里统一返回 XiaoHongShuVideo，由 _build_sau_uploader_kwargs 区分参数
        from uploader.xiaohongshu_uploader.main import XiaoHongShuVideo

        return XiaoHongShuVideo

    async def _build_sau_uploader_kwargs(
        self,
        task: PublishTask,
        account_file: str,
    ) -> dict[str, Any]:
        """构建 sau uploader 构造参数。

        FIX-8-3：对接 PublishTask 扩展字段：
            - task.publish_type：'video' 或 'note'，覆盖默认判定
            - task.image_paths：图文模式图片路径列表
            - task.note_content：图文模式笔记正文（优先于 description）
            - task.thumbnail_landscape_path：横版封面
            - task.thumbnail_portrait_path：竖版封面
            - task.cover_path：通用封面（退化方案）
        """
        publish_date: datetime | int = 0
        if task.scheduled_at:
            try:
                publish_date = datetime.fromisoformat(task.scheduled_at)
            except ValueError:
                publish_date = 0

        common_kwargs: dict[str, Any] = {
            "tags": task.tags or [],
            "publish_date": publish_date,
            "account_file": account_file,
        }

        # FIX-8-3：根据 publish_type 区分视频/图文
        if task.publish_type == "note" or (
            task.publish_type != "video" and task.image_paths
        ):
            # 图文笔记模式
            image_paths = task.image_paths or []
            if not image_paths and task.video_path:
                # 退化：从 video_path 解析（兼容旧调用方）
                image_paths = [
                    p.strip() for p in task.video_path.split(",") if p.strip()
                ]

            return {
                "title": task.title,
                "image_paths": image_paths,
                "desc": task.note_content or task.description or task.title,
                **common_kwargs,
            }
        else:
            # 视频模式
            video_kwargs: dict[str, Any] = {
                "title": task.title,
                "file_path": task.video_path,
                "desc": task.description or task.title,
                **common_kwargs,
            }

            # FIX-8-3：封面（优先竖版，因小红书以竖版为主）
            cover = (
                task.thumbnail_portrait_path
                or task.thumbnail_landscape_path
                or task.cover_path
            )
            if cover:
                video_kwargs["cover_path"] = cover

            return video_kwargs

    async def _get_sau_cookie_auth_func(self):
        async def xhs_cookie_auth(account_file: str) -> bool:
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
                        await page.goto("https://www.xiaohongshu.com", wait_until="domcontentloaded", timeout=30000)
                        await page.wait_for_timeout(2000)
                        if "login" in page.url.lower():
                            return False
                        login_btn = await page.get_by_text("登录").count()
                        return login_btn == 0
                    finally:
                        await browser.close()
            except Exception as exc:
                logger.warning(f"[xhs] cookie 校验异常: {exc}")
                return False

        return xhs_cookie_auth

    async def _get_sau_cookie_gen_func(self):
        async def xhs_cookie_gen(account_file: str, qrcode_callback=None, **kwargs):
            try:
                from patchright.async_api import async_playwright

                from utils.base_social_media import set_init_script
                from utils.login_qrcode import build_login_qrcode_path, save_data_url_image

                async with async_playwright() as playwright:
                    browser = await playwright.chromium.launch(headless=False)
                    context = await browser.new_context()
                    context = await set_init_script(context)
                    page = await context.new_page()
                    await page.goto("https://www.xiaohongshu.com")

                    try:
                        qr_img = page.locator('img[src^="data:image"]').first
                        await qr_img.wait_for(state="visible", timeout=30000)
                        qr_src = await qr_img.get_attribute("src")
                        if qr_src and qrcode_callback:
                            await qrcode_callback({
                                "image_data_url": qr_src,
                                "image_path": str(save_data_url_image(
                                    qr_src,
                                    build_login_qrcode_path(account_file, suffix="xhs_login"),
                                )),
                            })
                    except Exception:
                        pass

                    await page.wait_for_url("https://www.xiaohongshu.com/", timeout=300000)
                    await page.wait_for_timeout(2000)
                    await context.storage_state(path=account_file)
                    await browser.close()

                    return {
                        "success": True,
                        "status": "success",
                        "message": "小红书扫码登录成功",
                        "account_file": account_file,
                    }
            except Exception as exc:
                return {
                    "success": False,
                    "status": "failed",
                    "message": str(exc),
                    "account_file": account_file,
                }

        return xhs_cookie_gen

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """返回小红书"我的主页"URL。

        策略：从 cookie 中提取 customer_id 或 customer_sid 构造主页 URL
        https://www.xiaohongshu.com/user/profile/{user_id}
        """
        # 尝试从 cookie 中提取用户 ID
        # 小红书 cookie 中常见字段：customer_id, customer_sid, webId
        for cookie in cookies_list:
            name = cookie.get("name", "")
            if name in ("customer_id", "customer_sid"):
                user_id = cookie.get("value", "")
                if user_id:
                    return f"https://www.xiaohongshu.com/user/profile/{user_id}"

        # 兜底：访问首页，让浏览器自动跳转到登录用户的主页
        return "https://www.xiaohongshu.com/"

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """从小红书主页解析最新发布内容的 (content_id, content_url)。

        页面结构：小红书用户主页会渲染一个瀑布流卡片网格，
        每张卡片是一个笔记，链接形如 /explore/{note_id} 或 /discovery/item/{note_id}

        解析策略：
        1. 等待笔记卡片渲染（最多 8 秒）
        2. 通过 JS 提取第一张卡片的链接
        3. 从链接中提取 note_id 作为 content_id
        """
        try:
            # 等待笔记卡片出现
            try:
                await page.wait_for_selector(
                    'a[href*="/explore/"], a[href*="/discovery/item/"], section.note-item a',
                    timeout=8000,
                )
            except Exception:
                logger.warning("[xhs] 主页未出现笔记卡片")
                return None, None

            # 通过 JS 提取第一个笔记链接
            js_code = """
            () => {
                const link = document.querySelector(
                    'a[href*="/explore/"], a[href*="/discovery/item/"], section.note-item a'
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

            # 从 URL 提取 note_id
            # 形如：https://www.xiaohongshu.com/explore/64a1b2c3d4e5f6g7h8i9j0
            #       https://www.xiaohongshu.com/discovery/item/64a1b2c3d4e5f6g7h8i9j0
            match = re.search(r'/(?:explore|discovery/item)/([a-zA-Z0-9]+)', href)
            if not match:
                logger.warning(f"[xhs] 无法从 URL 提取 note_id: {href}")
                return None, None

            note_id = match.group(1)
            return note_id, href

        except Exception as exc:
            logger.warning(f"[xhs] 解析最新内容异常: {exc}")
            return None, None

    async def _verify_content_matches_task(
        self,
        page: Any,
        task: PublishTask,
        content_id: str,
        content_url: str | None,
    ) -> bool:
        """校验抓取到的 note_id 是否对应刚发布的内容。

        策略：访问 note 详情页，提取标题，与 task.title 做相似度比对。
        """
        if not content_url:
            return True

        try:
            await page.goto(content_url, wait_until="domcontentloaded", timeout=10000)
            await asyncio.sleep(1)

            js_code = """
            () => {
                const titleEl = document.querySelector(
                    '#detail-title, .note-content .title, meta[property="og:title"]'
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
                f"[xhs] 标题相似度校验: task_title={task.title[:30]} "
                f"page_title={page_title[:30]} similarity={similarity:.2f}"
            )
            return similarity >= 0.3

        except Exception as exc:
            logger.warning(f"[xhs] 校验内容匹配异常: {exc}")
            return True
