"""浏览器启动器（轻量版）。

设计要点
-------
- 基于 Playwright 启动全新 Chromium 实例（与 CDP 复用模式互补）
- 支持自定义 UA、代理、视口、Cookie 注入
- 使用 stealth.min.js 反检测脚本
- 与 tools/cdp_browser.py 互补：
  * cdp_browser.py: 复用用户已有的 Chrome 浏览器（反检测强）
  * browser_launcher.py: 启动全新 Chromium（适合服务器无 GUI 场景）

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from playwright.async_api import Browser, BrowserContext, Page, async_playwright

from ..core.config import STATIC_CONFIG
from ..core.logger import logger


# stealth.min.js 路径
_STEALTH_JS_PATH: Path = (
    Path(__file__).resolve().parent.parent / "libs" / "sau" / "libs" / "stealth.min.js"
)

# 默认视口
_DEFAULT_VIEWPORT = {"width": 1280, "height": 720}


class BrowserLauncher:
    """轻量级浏览器启动器。

    提供 launch_persistent / launch_ephemeral 两种模式：
    - launch_persistent: 持久化 user_data_dir，复用登录态
    - launch_ephemeral: 一次性浏览器，关闭即销毁
    """

    def __init__(self) -> None:
        self._playwright = None
        self._browser: Optional[Browser] = None
        self._stealth_js: Optional[str] = None

    async def launch_ephemeral(
        self,
        headless: bool = True,
        user_agent: Optional[str] = None,
        proxy: Optional[dict] = None,
        viewport: Optional[dict] = None,
        inject_stealth: bool = True,
    ) -> BrowserContext:
        """启动一次性浏览器（关闭即销毁）。

        Args:
            headless: 是否无头
            user_agent: 自定义 UA
            proxy: 代理参数（如 {"server": "http://1.2.3.4:8080"}）
            viewport: 视口大小
            inject_stealth: 是否注入反检测脚本

        Returns:
            BrowserContext 实例
        """
        if self._playwright is None:
            self._playwright = await async_playwright().start()

        logger.info("启动全新 Chromium 浏览器（一次性）")
        self._browser = await self._playwright.chromium.launch(
            headless=headless,
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--disable-blink-features=AutomationControlled",
                "--no-first-run",
                "--no-default-browser-check",
            ],
        )

        context_kwargs: dict = {
            "viewport": viewport or _DEFAULT_VIEWPORT,
            "locale": "zh-CN",
            "timezone_id": "Asia/Shanghai",
        }
        if user_agent:
            context_kwargs["user_agent"] = user_agent
        if proxy:
            context_kwargs["proxy"] = proxy

        context = await self._browser.new_context(**context_kwargs)

        if inject_stealth:
            await self._inject_stealth(context)

        return context

    async def launch_persistent(
        self,
        user_data_dir: str,
        headless: bool = True,
        user_agent: Optional[str] = None,
        proxy: Optional[dict] = None,
        viewport: Optional[dict] = None,
        inject_stealth: bool = True,
    ) -> BrowserContext:
        """启动持久化浏览器（保留登录态与配置）。

        Args:
            user_data_dir: 用户数据目录（存储 Cookie/缓存等）
            headless: 是否无头
            user_agent: 自定义 UA
            proxy: 代理参数
            viewport: 视口大小
            inject_stealth: 是否注入反检测脚本

        Returns:
            BrowserContext 实例
        """
        if self._playwright is None:
            self._playwright = await async_playwright().start()

        # 确保目录存在
        os.makedirs(user_data_dir, exist_ok=True)

        logger.info(f"启动持久化 Chromium: user_data_dir={user_data_dir}")

        context_kwargs: dict = {
            "viewport": viewport or _DEFAULT_VIEWPORT,
            "locale": "zh-CN",
            "timezone_id": "Asia/Shanghai",
            "user_data_dir": user_data_dir,
        }
        if user_agent:
            context_kwargs["user_agent"] = user_agent
        if proxy:
            context_kwargs["proxy"] = proxy

        context = await self._playwright.chromium.launch_persistent_context(
            headless=headless,
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--disable-blink-features=AutomationControlled",
                "--no-first-run",
                "--no-default-browser-check",
            ],
            **context_kwargs,
        )

        if inject_stealth:
            await self._inject_stealth(context)

        return context

    async def new_page(
        self,
        context: BrowserContext,
        url: Optional[str] = None,
    ) -> Page:
        """在指定 context 中创建新页面，可选跳转到 url。"""
        page = await context.new_page()

        if url:
            try:
                await page.goto(url, wait_until="domcontentloaded")
                logger.info(f"页面已跳转: {url}")
            except Exception as e:
                logger.error(f"页面跳转失败 {url}: {e}")

        return page

    async def close(self) -> None:
        """关闭浏览器与 Playwright。"""
        if self._browser is not None:
            try:
                await self._browser.close()
            except Exception:
                pass
            self._browser = None

        if self._playwright is not None:
            try:
                await self._playwright.stop()
            except Exception:
                pass
            self._playwright = None

        logger.info("BrowserLauncher 已关闭")

    async def _inject_stealth(self, context: BrowserContext) -> None:
        """向 context 注入 stealth.min.js 反检测脚本。"""
        try:
            if self._stealth_js is None:
                if not _STEALTH_JS_PATH.is_file():
                    logger.warning(f"stealth.min.js 文件不存在: {_STEALTH_JS_PATH}")
                    return
                self._stealth_js = _STEALTH_JS_PATH.read_text(encoding="utf-8")

            await context.add_init_script(self._stealth_js)
            logger.debug("stealth.min.js 已注入 context")
        except Exception as e:
            logger.error(f"注入 stealth.min.js 失败: {e}")


# 模块级单例
_launcher: Optional[BrowserLauncher] = None


async def get_browser_launcher() -> BrowserLauncher:
    """获取 BrowserLauncher 单例。"""
    global _launcher
    if _launcher is None:
        _launcher = BrowserLauncher()
        logger.info("BrowserLauncher 单例已创建")
    return _launcher


async def close_browser_launcher() -> None:
    """关闭 BrowserLauncher 单例。"""
    global _launcher
    if _launcher is not None:
        await _launcher.close()
        _launcher = None


__all__ = [
    "BrowserLauncher",
    "get_browser_launcher",
    "close_browser_launcher",
]
