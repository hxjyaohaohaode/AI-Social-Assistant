"""B站上传器（适配 social-auto-upload 的 bilibili_uploader）。"""

from __future__ import annotations

import asyncio
import re
from datetime import datetime
from typing import Any

from ..core.logger import logger
from ._sau_adapter import SauAdapterBase
from .base_uploader import PublishTask


class BilibiliUploader(SauAdapterBase):
    """B站上传器。"""

    platform = "bilibili"
    sau_module_path = "uploader.bilibili_uploader.runtime"

    async def _get_sau_uploader_class(self) -> type:
        # B3：runtime 现已导出 BilibiliVideo 兼容类（薄封装 biliup CLI），
        # 此前的 ImportError 导致注册被 registry 吞掉的问题已修复
        from uploader.bilibili_uploader.runtime import BilibiliVideo

        return BilibiliVideo

    async def _invoke_sau_upload(self, uploader: Any) -> None:
        """B3：biliup 二进制备就检查（可能触发阻塞网络下载）包 asyncio.to_thread。

        实际上传中的 subprocess.run / requests.get 阻塞调用同样在线程池执行：
        - 二进制下载：ensure_biliup_binary（本方法内 to_thread）
        - 上传子进程：BilibiliVideo.main() 内部 asyncio.to_thread
        """
        try:
            from ..libs.sau.uploader.bilibili_uploader.runtime import (
                build_biliup_runtime_path,
            )

            if not build_biliup_runtime_path().exists():
                from ..libs.sau.uploader.bilibili_uploader.runtime import (
                    ensure_biliup_binary,
                )

                await asyncio.to_thread(ensure_biliup_binary)
        except ImportError as exc:
            logger.warning(f"[bilibili] biliup runtime 不可用，跳过预检查: {exc}")

        await super()._invoke_sau_upload(uploader)

    async def _build_sau_uploader_kwargs(
        self,
        task: PublishTask,
        account_file: str,
    ) -> dict[str, Any]:
        """构建 sau uploader 构造参数。

        FIX-8-3：对接 PublishTask 扩展字段：
            - task.tid：B站分区ID（如 160=生活，1=动画，36=科技）
            - task.thumbnail_landscape_path：横版封面（B站以横版为主）
            - task.cover_path：通用封面（退化方案）
            - task.tags：B站标签（最多 10 个）
        """
        publish_date: datetime | int = 0
        if task.scheduled_at:
            try:
                publish_date = datetime.fromisoformat(task.scheduled_at)
            except ValueError:
                publish_date = 0

        kwargs: dict[str, Any] = {
            "title": task.title,
            "video_path": task.video_path,
            "tags": (task.tags or [])[:10],  # B站标签上限 10 个
            "publish_date": publish_date,
            "account_file": account_file,
            "description": task.description or task.title,
        }

        # FIX-8-3：B站分区ID（task.tid 优先，否则使用配置默认值）
        try:
            from ..config.bilibili_config import BILI_DEFAULT_TID

            default_tid = BILI_DEFAULT_TID
        except ImportError:
            default_tid = 160  # 生活分区作为兜底

        kwargs["tid"] = task.tid if task.tid is not None else default_tid

        # FIX-8-3：封面（B站以横版为主）
        cover = task.thumbnail_landscape_path or task.cover_path
        if cover:
            kwargs["cover_path"] = cover

        return kwargs

    async def _get_sau_cookie_auth_func(self):
        async def bili_cookie_auth(account_file: str) -> bool:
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
                        await page.goto("https://member.bilibili.com/platform/upload/video/frame", wait_until="domcontentloaded", timeout=30000)
                        await page.wait_for_timeout(2000)
                        if "login" in page.url.lower() or "passport.bilibili.com" in page.url:
                            return False
                        return True
                    finally:
                        await browser.close()
            except Exception:
                return False

        return bili_cookie_auth

    async def _get_sau_cookie_gen_func(self):
        async def bili_cookie_gen(account_file: str, qrcode_callback=None, **kwargs):
            try:
                from patchright.async_api import async_playwright

                from utils.base_social_media import set_init_script
                from utils.login_qrcode import build_login_qrcode_path, save_data_url_image

                async with async_playwright() as playwright:
                    browser = await playwright.chromium.launch(headless=False)
                    context = await browser.new_context()
                    context = await set_init_script(context)
                    page = await context.new_page()
                    await page.goto("https://passport.bilibili.com/login")

                    try:
                        qr_img = page.locator('img[src^="data:image"], div.qrcode-img img').first
                        await qr_img.wait_for(state="visible", timeout=30000)
                        qr_src = await qr_img.get_attribute("src")
                        if qr_src and qrcode_callback:
                            await qrcode_callback({
                                "image_data_url": qr_src,
                                "image_path": str(save_data_url_image(
                                    qr_src,
                                    build_login_qrcode_path(account_file, suffix="bili_login"),
                                )),
                            })
                    except Exception:
                        pass

                    await page.wait_for_url("https://www.bilibili.com/", timeout=300000)
                    await page.wait_for_timeout(2000)
                    await context.storage_state(path=account_file)
                    await browser.close()

                    return {"success": True, "status": "success", "message": "B站扫码登录成功", "account_file": account_file}
            except Exception as exc:
                return {"success": False, "status": "failed", "message": str(exc), "account_file": account_file}

        return bili_cookie_gen

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """返回B站"内容管理"页面URL。

        策略：使用B站创作中心的内容管理页面
        https://member.bilibili.com/platform/upload-manager/article/article
        这个页面会列出当前登录账号的所有已发布视频。
        """
        return "https://member.bilibili.com/platform/upload-manager/article/article"

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """从B站内容管理页面解析最新发布内容的 (bvid, content_url)。

        页面结构：内容管理页面会渲染一个视频列表，每条视频包含：
        - 视频标题（可点击跳转到详情页）
        - 视频链接形如 https://www.bilibili.com/video/{bvid}

        解析策略：
        1. 等待视频列表渲染（最多 8 秒）
        2. 通过 JS 提取第一条视频的链接
        3. 从链接中提取 bvid 作为 content_id
        """
        try:
            # 等待视频列表出现
            try:
                await page.wait_for_selector(
                    'a[href*="/video/BV"], a[href*="/video/av"]',
                    timeout=8000,
                )
            except Exception:
                logger.warning("[bilibili] 内容管理页面未出现视频列表")
                return None, None

            # 通过 JS 提取第一个视频链接
            js_code = """
            () => {
                const link = document.querySelector(
                    'a[href*="/video/BV"], a[href*="/video/av"]'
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

            # 从 URL 提取 bvid
            # 形如：https://www.bilibili.com/video/BV1xx411c7mD
            match = re.search(r'/video/(BV[\w]+|av\d+)', href)
            if not match:
                logger.warning(f"[bilibili] 无法从 URL 提取 bvid: {href}")
                return None, None

            bvid = match.group(1)
            return bvid, href

        except Exception as exc:
            logger.warning(f"[bilibili] 解析最新内容异常: {exc}")
            return None, None

    async def _verify_content_matches_task(
        self,
        page: Any,
        task: PublishTask,
        content_id: str,
        content_url: str | None,
    ) -> bool:
        """校验抓取到的 bvid 是否对应刚发布的内容。"""
        if not content_url:
            return True

        try:
            await page.goto(content_url, wait_until="domcontentloaded", timeout=10000)
            await asyncio.sleep(1)

            js_code = """
            () => {
                const titleEl = document.querySelector(
                    'h1.video-title, .video-info .title, meta[property="og:title"]'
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
                f"[bilibili] 标题相似度校验: task_title={task.title[:30]} "
                f"page_title={page_title[:30]} similarity={similarity:.2f}"
            )
            return similarity >= 0.3

        except Exception as exc:
            logger.warning(f"[bilibili] 校验内容匹配异常: {exc}")
            return True
