"""百家号上传器（适配 social-auto-upload 的 baijiahao_uploader）。"""

from __future__ import annotations

import asyncio
import re
from datetime import datetime
from typing import Any

from ..core.logger import logger
from ._sau_adapter import SauAdapterBase
from .base_uploader import PublishTask


class BaijiahaoUploader(SauAdapterBase):
    """百家号上传器。"""

    platform = "baijiahao"
    sau_module_path = "uploader.baijiahao_uploader.main"

    async def _get_sau_uploader_class(self) -> type:
        from uploader.baijiahao_uploader.main import BaiJiaHaoVideo

        return BaiJiaHaoVideo

    async def _build_sau_uploader_kwargs(
        self,
        task: PublishTask,
        account_file: str,
    ) -> dict[str, Any]:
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
        async def bjh_cookie_auth(account_file: str) -> bool:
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
                        await page.goto("https://baijiahao.baidu.com/builder/rc/edit?type=videoV2", wait_until="domcontentloaded", timeout=30000)
                        await page.wait_for_timeout(2000)
                        if "login" in page.url.lower() or "passport.baidu.com" in page.url:
                            return False
                        return True
                    finally:
                        await browser.close()
            except Exception:
                return False

        return bjh_cookie_auth

    async def _get_sau_cookie_gen_func(self):
        async def bjh_cookie_gen(account_file: str, qrcode_callback=None, **kwargs):
            try:
                from patchright.async_api import async_playwright

                from utils.base_social_media import set_init_script
                from utils.login_qrcode import build_login_qrcode_path, save_data_url_image

                async with async_playwright() as playwright:
                    browser = await playwright.chromium.launch(headless=False)
                    context = await browser.new_context()
                    context = await set_init_script(context)
                    page = await context.new_page()
                    await page.goto("https://baijiahao.baidu.com")

                    try:
                        qr_img = page.locator('img[src^="data:image"], div.qrcode img').first
                        await qr_img.wait_for(state="visible", timeout=30000)
                        qr_src = await qr_img.get_attribute("src")
                        if qr_src and qrcode_callback:
                            await qrcode_callback({
                                "image_data_url": qr_src,
                                "image_path": str(save_data_url_image(
                                    qr_src,
                                    build_login_qrcode_path(account_file, suffix="bjh_login"),
                                )),
                            })
                    except Exception:
                        pass

                    await page.wait_for_url("https://baijiahao.baidu.com/builder/rc/edit?type=videoV2", timeout=300000)
                    await page.wait_for_timeout(2000)
                    await context.storage_state(path=account_file)
                    await browser.close()

                    return {"success": True, "status": "success", "message": "百家号扫码登录成功", "account_file": account_file}
            except Exception as exc:
                return {"success": False, "status": "failed", "message": str(exc), "account_file": account_file}

        return bjh_cookie_gen

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """返回百家号"内容管理"页面URL。

        策略：使用百家号创作中心的内容管理页面
        https://baijiahao.baidu.com/builder/rc/api/content/file/lists
        这个页面会列出当前登录账号的所有已发布内容。
        """
        return "https://baijiahao.baidu.com/builder/rc/api/content/file/lists"

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """从百家号内容管理页面解析最新发布内容的 (content_id, content_url)。

        页面结构：百家号内容管理页面会渲染一个内容列表，
        每条内容包含：
        - 内容标题（可点击跳转到详情页）
        - 内容链接形如 https://baijiahao.baidu.com/s?id={content_id}

        解析策略：
        1. 等待内容列表渲染（最多 8 秒）
        2. 通过 JS 提取第一条内容的链接
        3. 从链接中提取 content_id（百家号的 content_id 是数字串）
        """
        try:
            # 等待内容列表出现
            try:
                await page.wait_for_selector(
                    'a[href*="s?id="], a[href*="/builder/rc/edit?id="], .article-item a',
                    timeout=8000,
                )
            except Exception:
                logger.warning("[baijiahao] 内容管理页面未出现内容列表")
                return None, None

            # 通过 JS 提取第一个内容链接
            js_code = """
            () => {
                const link = document.querySelector(
                    'a[href*="s?id="], a[href*="/builder/rc/edit?id="], .article-item a'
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

            # 从 URL 提取 content_id
            # 形如：https://baijiahao.baidu.com/s?id=1734567890123456789
            #       https://baijiahao.baidu.com/builder/rc/edit?id=1734567890123456789
            match = re.search(r'[?&]id=(\d+)', href)
            if not match:
                logger.warning(f"[baijiahao] 无法从 URL 提取 content_id: {href}")
                return None, None

            content_id = match.group(1)
            # 构造标准的内容 URL
            content_url = f"https://baijiahao.baidu.com/s?id={content_id}"
            return content_id, content_url

        except Exception as exc:
            logger.warning(f"[baijiahao] 解析最新内容异常: {exc}")
            return None, None

    async def _verify_content_matches_task(
        self,
        page: Any,
        task: PublishTask,
        content_id: str,
        content_url: str | None,
    ) -> bool:
        """校验抓取到的 content_id 是否对应刚发布的内容。"""
        if not content_url:
            return True

        try:
            await page.goto(content_url, wait_until="domcontentloaded", timeout=10000)
            await asyncio.sleep(1)

            js_code = """
            () => {
                const titleEl = document.querySelector(
                    '.article-title, h1.title, meta[property="og:title"]'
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
                f"[baijiahao] 标题相似度校验: task_title={task.title[:30]} "
                f"page_title={page_title[:30]} similarity={similarity:.2f}"
            )
            return similarity >= 0.3

        except Exception as exc:
            logger.warning(f"[baijiahao] 校验内容匹配异常: {exc}")
            return True
