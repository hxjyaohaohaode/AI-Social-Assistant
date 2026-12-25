"""轻量 Chromium 管理器（render 免费版 512MB 优化）。

设计要点：
- 预热常驻+闲时释放 Chrome（决策确认）
- 轻量模式：禁用图片/CSS/插件/扩展
- 单进程模式：--single-process + --no-zygote
- 内存超 450MB 主动 GC
- 僵死检测+自动 kill 重启
- B2：CHROMIUM_MAX_INSTANCES 上限（默认 3），超限 LRU 关闭最旧 context
- B2：健康检查循环对 _browser/_contexts 的访问一律持 self._lock，
      消除与 get_context 并发导致的崩溃路径（如对 None 调 new_page）
"""

from __future__ import annotations

import asyncio
import gc
import os
import time
from collections import OrderedDict
from typing import Any

from playwright.async_api import Browser, BrowserContext, async_playwright

from .config import STATIC_CONFIG
from .logger import logger


# Chromium 启动参数（render 免费版优化）
CHROMIUM_LAUNCH_ARGS = [
    "--no-sandbox",
    "--disable-dev-shm-usage",          # 解决 render 共享内存不足
    "--disable-gpu",
    "--disable-software-rasterizer",
    "--disable-extensions",
    "--disable-plugins",
    "--disable-images",                 # 不加载图片（采集场景）
    "--disable-css",                    # 不加载 CSS（采集场景）
    "--memory-pressure-off",
    "--single-process",                 # 单进程模式，省内存
    "--no-zygote",                      # 不启动 zygote 进程
    "--disable-background-networking",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-translate",
    "--disable-features=site-per-process",
    "--disable-features=AudioServiceOutOfProcess",
]


def _default_max_instances() -> int:
    """读取 CHROMIUM_MAX_INSTANCES（默认 3，最小 1）。"""
    try:
        return max(1, int(os.getenv("CHROMIUM_MAX_INSTANCES", "3")))
    except ValueError:
        return 3


class ChromiumManager:
    """Chromium 进程管理器。

    特性：
    - 预热常驻：启动时创建 BrowserContext 池
    - 闲时释放：5 分钟无任务时关闭 Browser
    - 内存监控：超过 450MB 主动 GC
    - 僵死检测：60 秒无响应自动 kill 重启
    - 实例上限：context 数超 CHROMIUM_MAX_INSTANCES 时按 LRU 关闭最旧者
    """

    def __init__(
        self,
        idle_timeout_seconds: int = 300,  # 5 分钟无任务释放
        memory_threshold_mb: int = 450,   # 内存阈值
        health_check_interval: int = 60,  # 健康检查间隔
        max_instances: int | None = None, # context 上限（B2）
    ):
        self.idle_timeout_seconds = idle_timeout_seconds
        self.memory_threshold_mb = memory_threshold_mb
        self.health_check_interval = health_check_interval
        # B2：并发 context 上限（env 可覆盖，默认 3）
        self.max_instances = max_instances or _default_max_instances()

        self._playwright = None
        self._browser: Browser | None = None
        # account_id -> context；OrderedDict 维护 LRU 顺序（尾部最新，头部最旧）
        self._contexts: "OrderedDict[str, BrowserContext]" = OrderedDict()
        self._last_activity: float = time.time()
        self._lock = asyncio.Lock()
        self._health_check_task: asyncio.Task | None = None
        self._is_healthy = True

    async def start(self) -> None:
        """启动 Chromium 管理器（不立即启动 Browser，预热仅创建 playwright）。"""
        self._playwright = await async_playwright().start()
        logger.info(
            f"Chromium 管理器已启动（预热模式，Browser 暂未启动，"
            f"max_instances={self.max_instances}）"
        )

        # 启动健康检查任务
        self._health_check_task = asyncio.create_task(self._health_check_loop())

    async def stop(self) -> None:
        """停止 Chromium 管理器（关闭所有 Browser 与 playwright）。"""
        if self._health_check_task:
            self._health_check_task.cancel()
            try:
                await self._health_check_task
            except asyncio.CancelledError:
                pass

        async with self._lock:
            await self._close_all_contexts_locked()

            if self._browser:
                try:
                    await self._browser.close()
                except Exception:
                    pass
                self._browser = None

        if self._playwright:
            await self._playwright.stop()
            self._playwright = None

        logger.info("Chromium 管理器已停止")

    async def get_context(self, account_id: str, cookies: list[dict] | None = None) -> BrowserContext:
        """获取指定账号的 BrowserContext。

        Args:
            account_id: 账号 ID
            cookies: 可选的 Cookie 列表（首次创建时注入）

        Returns:
            BrowserContext 实例
        """
        async with self._lock:
            self._last_activity = time.time()

            # 如果已存在 context，直接返回并刷新 LRU 顺序
            if account_id in self._contexts:
                self._contexts.move_to_end(account_id)
                return self._contexts[account_id]

            # B2：LRU 上限 —— 新建前先关闭最旧 context
            await self._evict_oldest_if_over_limit_locked()

            # 否则创建新的 context（防御式：Browser 若已失效则重启一次）
            if not self._browser:
                await self._launch_browser()

            try:
                context = await self._browser.new_context(
                    viewport={"width": 1280, "height": 720},
                    locale="zh-CN",
                    timezone_id="Asia/Shanghai",
                )
            except Exception:
                # Browser 可能已被平台回收/僵死：重置后重启一次再试
                logger.warning("创建 BrowserContext 失败，尝试重启 Chromium Browser")
                await self._reset_browser_locked()
                context = await self._browser.new_context(
                    viewport={"width": 1280, "height": 720},
                    locale="zh-CN",
                    timezone_id="Asia/Shanghai",
                )

            if cookies:
                await context.add_cookies(cookies)

            self._contexts[account_id] = context
            logger.info(
                f"为账号 {account_id} 创建 BrowserContext "
                f"({len(self._contexts)}/{self.max_instances})"
            )
            return context

    async def release_context(self, account_id: str) -> None:
        """释放指定账号的 BrowserContext。"""
        async with self._lock:
            if account_id in self._contexts:
                try:
                    await self._contexts[account_id].close()
                except Exception:
                    pass
                del self._contexts[account_id]
                logger.info(f"已释放账号 {account_id} 的 BrowserContext")

    # ------------------------------------------------------------------
    # 内部方法（除注明外均要求调用方持有 self._lock）
    # ------------------------------------------------------------------

    async def _evict_oldest_if_over_limit_locked(self) -> None:
        """B2：context 数达到上限时按 LRU 关闭最旧者（锁内调用）。

        注意：被驱逐的 context 可能仍有关联页面，驱逐后其页面操作会抛错；
        调用方（publish 流程）应在 finally 中及时 release_context 以避免被动驱逐。
        """
        while len(self._contexts) >= self.max_instances:
            oldest_id, oldest_ctx = self._contexts.popitem(last=False)
            logger.warning(
                f"BrowserContext 数达到上限 {self.max_instances}，"
                f"LRU 关闭最旧 context: {oldest_id}"
            )
            try:
                await oldest_ctx.close()
            except Exception as exc:
                logger.warning(f"关闭最旧 BrowserContext 失败: {exc}")

    async def _launch_browser(self) -> None:
        """启动 Browser（轻量模式）。锁内调用。"""
        if not self._playwright:
            raise RuntimeError("Playwright 未启动")

        self._browser = await self._playwright.chromium.launch(
            executable_path=STATIC_CONFIG.chromium_path or None,
            headless=STATIC_CONFIG.chromium_headless,
            args=CHROMIUM_LAUNCH_ARGS,
        )
        logger.info("Chromium Browser 已启动（轻量模式）")

    async def _reset_browser_locked(self) -> None:
        """强制关闭并清空当前 Browser 引用（锁内调用），下次 get_context 时重启。"""
        if self._browser:
            try:
                await self._browser.close()
            except Exception:
                pass
            self._browser = None

    async def _close_all_contexts_locked(self) -> None:
        """关闭所有 BrowserContext（锁内调用，不重复加锁防死锁）。"""
        for account_id in list(self._contexts.keys()):
            ctx = self._contexts.pop(account_id)
            try:
                await ctx.close()
            except Exception:
                pass
        logger.debug("已关闭全部 BrowserContext")

    async def _close_all_contexts(self) -> None:
        """关闭所有 BrowserContext（对外封装，自行持锁）。"""
        async with self._lock:
            await self._close_all_contexts_locked()

    async def _health_check_loop(self) -> None:
        """健康检查循环：内存监控 + 闲时释放 + 僵死检测。

        B2：对 _browser/_contexts 的全部读写一律持 self._lock，
        避免与 get_context/release_context 并发时出现悬空引用崩溃。
        """
        while True:
            try:
                await asyncio.sleep(self.health_check_interval)

                async with self._lock:
                    # 1. 闲时释放：超过 idle_timeout 无活动，关闭 Browser
                    if (
                        not self._contexts
                        and self._browser
                        and time.time() - self._last_activity > self.idle_timeout_seconds
                    ):
                        logger.info(f"闲时超过 {self.idle_timeout_seconds}s，释放 Chromium Browser")
                        try:
                            await self._browser.close()
                        except Exception:
                            pass
                        self._browser = None

                    # 2. 内存监控：超过阈值主动 GC
                    memory_mb = self._get_process_memory_mb()
                    if memory_mb > self.memory_threshold_mb:
                        logger.warning(f"内存占用 {memory_mb}MB 超过阈值 {self.memory_threshold_mb}MB，触发 GC")
                        gc.collect()
                        # 如果 GC 后仍然过高，关闭 Browser 释放内存
                        memory_after = self._get_process_memory_mb()
                        if memory_after > self.memory_threshold_mb:
                            logger.error(f"GC 后内存仍过高 ({memory_after}MB)，关闭 Browser 释放内存")
                            await self._close_all_contexts_locked()
                            if self._browser:
                                try:
                                    await self._browser.close()
                                except Exception:
                                    pass
                                self._browser = None

                    # 3. 僵死检测：Browser 是否响应（引用在锁内取出后立即使用）
                    if self._browser and not await self._is_browser_responsive(self._browser):
                        logger.error("Browser 僵死，强制重启")
                        await self._close_all_contexts_locked()
                        await self._reset_browser_locked()

            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"健康检查异常: {e}")

    @staticmethod
    async def _is_browser_responsive(browser: Browser) -> bool:
        """检测给定 Browser 是否响应（创建一个测试 page 看是否能正常操作）。"""
        try:
            page = await browser.new_page()
            await page.set_content("<html><body>health-check</body></html>")
            await page.close()
            return True
        except Exception:
            return False

    @staticmethod
    def _get_process_memory_mb() -> float:
        """获取当前进程内存占用（MB）。"""
        try:
            import psutil
            process = psutil.Process(os.getpid())
            return process.memory_info().rss / 1024 / 1024
        except ImportError:
            return 0.0

    @property
    def is_healthy(self) -> bool:
        return self._is_healthy

    @property
    def active_contexts_count(self) -> int:
        return len(self._contexts)


# 全局单例
_chromium_manager: ChromiumManager | None = None


async def get_chromium_manager() -> ChromiumManager:
    """获取 Chromium 管理器单例。"""
    global _chromium_manager
    if _chromium_manager is None:
        _chromium_manager = ChromiumManager()
        await _chromium_manager.start()
    return _chromium_manager


async def close_chromium_manager() -> None:
    """关闭 Chromium 管理器。"""
    global _chromium_manager
    if _chromium_manager is not None:
        await _chromium_manager.stop()
        _chromium_manager = None
