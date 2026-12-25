# -*- coding: utf-8 -*-
"""CDP 浏览器管理器。

信息时效: 截至 2026-07-28

设计要点
-------
1. 通过 Chrome DevTools Protocol (CDP) 连接用户已有的 Chrome / Edge，复用登录态与配置。
2. 跨平台自动检测 Windows / macOS / Linux 下的 Chrome / Edge 安装路径。
3. 启动失败重试 3 次，每次启动后最多等待 30 秒 CDP 端口可用。
4. 按 context_id 缓存 BrowserContext，支持 Cookie 注入与会话隔离。
5. 通过 add_init_script 加载 stealth.min.js 反检测脚本。
6. 与 core/chromium.py 互补：chromium.py 是 render 免费版的轻量全新启动模式；
   本模块面向用户本机/开发机的 CDP 复用模式。

参考来源：MediaCrawler 项目架构思想（仅参考设计，未复制源码）；
Playwright CDP 官方文档：
https://playwright.dev/python/docs/api/class-browsertype#browser-type-connect-over-cdp
"""

from __future__ import annotations

import asyncio
import os
import platform
import socket
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

from playwright.async_api import Browser, BrowserContext, Page, async_playwright

from ..core.config import STATIC_CONFIG
from ..core.logger import logger


# ============================================================================
# CDP 配置（从环境变量读取，启动时确定）
# ============================================================================
# 说明：用户列出的 ENABLE_CDP_MODE / CDP_DEBUG_PORT 等配置项未在 STATIC_CONFIG 中定义，
# 此处独立维护 CDP 专属 dataclass，与 STATIC_CONFIG 风格保持一致，避免污染 core/config.py。


@dataclass(frozen=True)
class CDPConfig:
    """CDP 浏览器专属配置（启动时一次性确定，运行期不刷新）。"""

    enable_cdp_mode: bool = os.getenv("ENABLE_CDP_MODE", "true").lower() == "true"
    cdp_debug_port: int = int(os.getenv("CDP_DEBUG_PORT", "9222"))
    cdp_headless: bool = os.getenv("CDP_HEADLESS", "false").lower() == "true"
    cdp_connect_existing: bool = os.getenv("CDP_CONNECT_EXISTING", "true").lower() == "true"
    browser_launch_timeout: int = int(os.getenv("BROWSER_LAUNCH_TIMEOUT", "60"))
    auto_close_browser: bool = os.getenv("AUTO_CLOSE_BROWSER", "true").lower() == "true"
    custom_browser_path: str = os.getenv("CUSTOM_BROWSER_PATH", "")


_CDP_CONFIG = CDPConfig()


# ============================================================================
# Chrome / Edge 安装路径候选列表（按操作系统分类，顺序即优先级：Chrome 优先于 Edge）
# ============================================================================

_WINDOWS_BROWSER_PATHS: list[str] = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]

_MACOS_BROWSER_PATHS: list[str] = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
]

_LINUX_BROWSER_PATHS: list[str] = [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/microsoft-edge",
]


def _detect_browser_path() -> str | None:
    """自动检测系统 Chrome / Edge 安装路径，返回第一个存在的路径。

    检测顺序：操作系统候选列表 -> STATIC_CONFIG.chromium_path（来自主配置）。
    与 core/chromium.py 共享 STATIC_CONFIG.chromium_path，保证两套浏览器
    管理器对"浏览器路径"的配置来源一致。
    """
    system = platform.system()
    if system == "Windows":
        candidates = _WINDOWS_BROWSER_PATHS
    elif system == "Darwin":
        candidates = _MACOS_BROWSER_PATHS
    else:
        candidates = _LINUX_BROWSER_PATHS

    # 末尾追加主配置 STATIC_CONFIG.chromium_path 作为最后 fallback，
    # 与 core/chromium.py 保持配置来源一致
    fallback_path = STATIC_CONFIG.chromium_path
    if fallback_path and fallback_path not in candidates:
        candidates = candidates + [fallback_path]

    for path in candidates:
        if os.path.isfile(path):
            logger.debug(f"检测到浏览器路径: {path}")
            return path

    logger.warning(f"未在系统 {system} 中找到 Chrome / Edge 浏览器")
    return None


# ============================================================================
# CDP 端口可用性检测
# ============================================================================


def _is_port_in_use(host: str = "127.0.0.1", port: int = 9222) -> bool:
    """通过尝试 TCP 连接判断端口是否已被监听（CDP 服务是否就绪）。"""
    try:
        with socket.create_connection((host, port), timeout=1):
            return True
    except (socket.timeout, ConnectionRefusedError, OSError):
        return False


async def _wait_for_port_ready(port: int, timeout: int = 30) -> bool:
    """异步轮询等待 CDP 调试端口可用。

    Chrome 启动到 CDP 端口真正可监听存在数百毫秒到数秒延迟，需轮询确认。
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if _is_port_in_use(port=port):
            return True
        await asyncio.sleep(0.5)
    return False


# ============================================================================
# Chrome 启动参数（CDP 模式：保留用户体验，仅禁用干扰自动化的功能）
# ============================================================================

_CDP_CHROME_ARGS: list[str] = [
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-blink-features=AutomationControlled",  # 隐藏 webdriver 标志
    "--disable-extensions",
    "--disable-plugins",
    "--disable-popup-blocking",
    "--disable-translate",
    "--disable-default-apps",
    "--disable-background-networking",
    "--disable-sync",
    "--no-sandbox",
    "--disable-dev-shm-usage",
]

# stealth.min.js 路径：tools/cdp_browser.py -> 上一级 cookie-auto/ -> libs/sau/libs/
_STEALTH_JS_PATH: Path = (
    Path(__file__).resolve().parent.parent / "libs" / "sau" / "libs" / "stealth.min.js"
)


# ============================================================================
# CDPBrowserManager 主类
# ============================================================================


class CDPBrowserManager:
    """CDP 浏览器管理器。

    职责：启动 / 检测 / 连接用户已有的 Chrome / Edge，维护多个 BrowserContext
    实现账号级会话隔离，支持 Cookie 注入与 stealth.min.js 反检测。
    """

    def __init__(self) -> None:
        self._config: CDPConfig = _CDP_CONFIG
        self._playwright = None
        self._browser: Browser | None = None
        self._process: subprocess.Popen | None = None
        self._contexts: dict[str, BrowserContext] = {}
        self._lock: asyncio.Lock = asyncio.Lock()
        self._stealth_js: str | None = None

    # ---------------------- 公开接口 ----------------------

    def is_cdp_enabled(self) -> bool:
        """是否启用 CDP 模式。"""
        return self._config.enable_cdp_mode

    def get_debug_port(self) -> int:
        """获取 CDP 调试端口。"""
        return self._config.cdp_debug_port

    async def start_browser(self) -> bool:
        """启动 Chrome 浏览器（带 --remote-debugging-port 参数）。

        - 优先复用已存在的 CDP 浏览器（CDP_CONNECT_EXISTING=True 时）
        - 自动检测 Chrome / Edge 路径（CUSTOM_BROWSER_PATH 优先级最高）
        - 启动失败重试 3 次，每次等待 CDP 端口可用最多 30 秒

        Returns:
            True 表示浏览器就绪可供 CDP 连接，False 表示失败。
        """
        if not self.is_cdp_enabled():
            logger.warning("CDP 模式未启用，跳过浏览器启动")
            return False

        # 优先复用已存在的浏览器
        if self._config.cdp_connect_existing and await self._check_existing_browser():
            logger.info(
                f"检测到已存在的 CDP 浏览器（端口 {self._config.cdp_debug_port}），将复用"
            )
            return True

        # 检测浏览器路径
        browser_path = self._config.custom_browser_path or _detect_browser_path()
        if not browser_path:
            logger.error("未找到可用的 Chrome / Edge 浏览器，启动失败")
            return False

        # 重试启动（最多 3 次）
        max_retries = 3
        for attempt in range(max_retries):
            try:
                logger.info(f"启动浏览器（尝试 {attempt + 1}/{max_retries}）: {browser_path}")
                self._process = self._launch_process(browser_path)

                if await _wait_for_port_ready(self._config.cdp_debug_port, timeout=30):
                    logger.info(f"CDP 端口 {self._config.cdp_debug_port} 已就绪")
                    return True

                logger.warning(f"等待 CDP 端口超时（尝试 {attempt + 1}），将清理后重试")
                self._kill_process()
            except Exception as e:
                logger.error(f"启动浏览器异常（尝试 {attempt + 1}）: {e}")
                self._kill_process()

        logger.error(f"浏览器启动失败，已重试 {max_retries} 次")
        return False

    async def connect(self) -> bool:
        """通过 CDP 协议连接浏览器。

        流程：懒加载 Playwright -> 尝试直连已存在浏览器 -> 失败则启动后重连。

        Returns:
            True 表示连接成功，False 表示失败。
        """
        if not self.is_cdp_enabled():
            return False

        if self._playwright is None:
            self._playwright = await async_playwright().start()

        endpoint = f"http://127.0.0.1:{self._config.cdp_debug_port}"

        # 首次尝试：直连已存在的浏览器
        if await self._check_existing_browser():
            try:
                self._browser = await self._playwright.chromium.connect_over_cdp(endpoint)
                logger.info(f"CDP 连接成功: {endpoint}")
                return True
            except Exception as e:
                logger.warning(f"CDP 直接连接失败: {e}")

        # 二次尝试：启动浏览器后重连
        logger.info("CDP 直连失败，尝试启动浏览器后重连")
        if await self.start_browser():
            try:
                self._browser = await self._playwright.chromium.connect_over_cdp(endpoint)
                logger.info(f"CDP 重连成功: {endpoint}")
                return True
            except Exception as e:
                logger.error(f"CDP 重连仍失败: {e}")

        return False

    async def get_context(
        self,
        context_id: str,
        cookies: list[dict] | None = None,
    ) -> BrowserContext:
        """获取指定 ID 的 BrowserContext（复用或新建）。

        Args:
            context_id: 上下文唯一标识（通常为账号 ID）。
            cookies: 可选 Cookie 列表（仅首次创建时注入）。

        Returns:
            BrowserContext 实例。

        Raises:
            RuntimeError: CDP 浏览器未连接且自动连接失败。
        """
        async with self._lock:
            # 复用已有 context
            if context_id in self._contexts:
                return self._contexts[context_id]

            # 确保 Browser 已连接
            if self._browser is None:
                if not await self.connect():
                    raise RuntimeError("CDP 浏览器未连接，无法创建 BrowserContext")

            # 创建新 context
            context = await self._browser.new_context(
                viewport={"width": 1280, "height": 720},
                locale="zh-CN",
                timezone_id="Asia/Shanghai",
            )

            # 注入 Cookie
            if cookies:
                await context.add_cookies(cookies)
                logger.info(f"Context {context_id} 已注入 {len(cookies)} 个 Cookie")

            # 注入反检测脚本
            await self._inject_stealth_script(context)

            self._contexts[context_id] = context
            logger.info(f"已创建 BrowserContext: {context_id}")
            return context

    async def new_page(self, context_id: str, url: str | None = None) -> Page:
        """在指定 context 中创建新页面，可选跳转到 url。"""
        context = await self.get_context(context_id)
        page = await context.new_page()

        if url:
            try:
                await page.goto(url, wait_until="domcontentloaded")
                logger.info(f"页面已跳转: {url}")
            except Exception as e:
                logger.error(f"页面跳转失败 {url}: {e}")

        return page

    async def close_context(self, context_id: str) -> None:
        """关闭指定 context。"""
        async with self._lock:
            context = self._contexts.pop(context_id, None)
            if context is None:
                logger.debug(f"Context {context_id} 不存在，跳过关闭")
                return

            try:
                await context.close()
                logger.info(f"已关闭 BrowserContext: {context_id}")
            except Exception as e:
                logger.error(f"关闭 context {context_id} 异常: {e}")

    async def close_all(self) -> None:
        """关闭所有 context 与浏览器，释放 Playwright 资源。

        若 AUTO_CLOSE_BROWSER=True，同时杀掉本管理器启动的浏览器子进程。
        """
        async with self._lock:
            # 1. 关闭所有 context
            for cid in list(self._contexts.keys()):
                context = self._contexts.pop(cid, None)
                if context is not None:
                    try:
                        await context.close()
                    except Exception:
                        pass
            logger.info("已关闭所有 BrowserContext")

            # 2. 关闭 Browser 连接（disconnect，不杀进程）
            if self._browser is not None:
                try:
                    await self._browser.close()
                except Exception:
                    pass
                self._browser = None

            # 3. 停止 Playwright
            if self._playwright is not None:
                try:
                    await self._playwright.stop()
                except Exception:
                    pass
                self._playwright = None

            # 4. 杀掉子进程（仅当本管理器启动了浏览器时）
            if self._config.auto_close_browser:
                self._kill_process()

            logger.info("CDP 浏览器管理器已关闭")

    async def health_check(self) -> bool:
        """健康检查：CDP 端口已监听 且 Browser 实例存活。"""
        if not self.is_cdp_enabled():
            return False
        if not _is_port_in_use(port=self._config.cdp_debug_port):
            return False
        if self._browser is None:
            return False
        return True

    # ---------------------- 内部辅助方法 ----------------------

    def _launch_process(self, browser_path: str) -> subprocess.Popen:
        """启动 Chrome / Edge 子进程（带 CDP 调试端口参数）。"""
        cmd: list[str] = [
            browser_path,
            f"--remote-debugging-port={self._config.cdp_debug_port}",
        ] + _CDP_CHROME_ARGS

        # 无头模式：使用 Chrome 新版 headless（保留更多 API 兼容性）
        if self._config.cdp_headless:
            cmd.append("--headless=new")

        # Windows 平台隐藏控制台窗口
        creationflags = 0
        if sys.platform == "win32":
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)

        return subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creationflags,
        )

    def _kill_process(self) -> None:
        """杀掉浏览器子进程（先 terminate，超时 5 秒再 kill）。"""
        if self._process is None:
            return

        try:
            self._process.terminate()
            self._process.wait(timeout=5)
            logger.info("浏览器子进程已正常终止")
        except subprocess.TimeoutExpired:
            self._process.kill()
            logger.warning("浏览器子进程超时未终止，已强制 kill")
        except Exception as e:
            logger.warning(f"杀掉浏览器进程异常: {e}")
        finally:
            self._process = None

    async def _check_existing_browser(self) -> bool:
        """检测已存在的 CDP 浏览器是否在监听调试端口。"""
        return _is_port_in_use(port=self._config.cdp_debug_port)

    async def _inject_stealth_script(self, context: BrowserContext) -> None:
        """向 BrowserContext 注入 stealth.min.js 反检测脚本。

        通过 add_init_script 在每个新页面加载前注入脚本，
        屏蔽 navigator.webdriver 等自动化指纹特征。
        """
        try:
            # 懒加载脚本内容（首次注入时读取并缓存）
            if self._stealth_js is None:
                if not _STEALTH_JS_PATH.is_file():
                    logger.warning(f"stealth.min.js 文件不存在: {_STEALTH_JS_PATH}")
                    return
                self._stealth_js = _STEALTH_JS_PATH.read_text(encoding="utf-8")

            await context.add_init_script(self._stealth_js)
            logger.debug("stealth.min.js 已注入 context")
        except Exception as e:
            logger.error(f"注入 stealth.min.js 失败: {e}")


# ============================================================================
# 模块级单例（与 core/chromium.py 的 get_chromium_manager 风格保持一致）
# ============================================================================

_cdp_manager: CDPBrowserManager | None = None


async def get_cdp_manager() -> CDPBrowserManager:
    """获取 CDP 浏览器管理器单例。

    注意：本函数仅创建实例，不自动启动浏览器或建立 CDP 连接，
    调用方需显式调用 manager.connect() 完成连接。
    """
    global _cdp_manager
    if _cdp_manager is None:
        _cdp_manager = CDPBrowserManager()
        logger.info("CDP 浏览器管理器单例已创建")
    return _cdp_manager


async def close_cdp_manager() -> None:
    """清理 CDP 浏览器管理器单例（幂等，多次调用安全）。"""
    global _cdp_manager
    if _cdp_manager is not None:
        await _cdp_manager.close_all()
        _cdp_manager = None
        logger.info("CDP 浏览器管理器单例已清理")
