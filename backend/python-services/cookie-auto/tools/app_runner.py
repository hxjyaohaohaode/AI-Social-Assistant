"""应用启动器。

设计要点
-------
- 提供 AppRunner 统一管理应用生命周期
- 负责初始化日志、配置、数据库、Redis、代理池等基础设施
- 注册优雅关闭（SIGINT/SIGTERM）回调
- 支持 async context manager 用法（async with）

适用场景
-------
- CLI 入口启动应用
- API 服务启动前初始化
- Worker 进程启动

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import asyncio
import signal
import sys
from contextlib import asynccontextmanager
from typing import AsyncIterator, Callable, List, Optional

from ..core.config import STATIC_CONFIG
from ..core.logger import logger


class AppRunner:
    """应用启动器，管理基础设施初始化与优雅关闭。

    使用方式 1：async with
        async with AppRunner() as runner:
            await my_app()

    使用方式 2：手动管理
        runner = AppRunner()
        await runner.startup()
        try:
            await my_app()
        finally:
            await runner.shutdown()
    """

    def __init__(
        self,
        app_name: str = "cookie-auto",
        enable_proxy_pool: bool = False,
        enable_db: bool = True,
        enable_redis: bool = True,
    ) -> None:
        """初始化应用启动器。

        Args:
            app_name: 应用名称（用于日志）
            enable_proxy_pool: 是否启动代理池
            enable_db: 是否初始化数据库
            enable_redis: 是否初始化 Redis
        """
        self.app_name = app_name
        self._enable_proxy_pool = enable_proxy_pool
        self._enable_db = enable_db
        self._enable_redis = enable_redis

        self._shutdown_handlers: List[Callable] = []
        self._started = False
        self._shutdown_event = asyncio.Event()

    async def startup(self) -> None:
        """启动应用，按顺序初始化基础设施。"""
        if self._started:
            logger.warning(f"{self.app_name} 已经启动，跳过重复初始化")
            return

        logger.info(f"=== {self.app_name} 启动中 ===")

        # 1. 初始化数据库（如果启用）
        if self._enable_db:
            await self._init_database()

        # 2. 初始化 Redis（如果启用）
        if self._enable_redis:
            await self._init_redis()

        # 3. 初始化代理池（如果启用）
        if self._enable_proxy_pool:
            await self._init_proxy_pool()

        # 4. 注册信号处理（仅 Unix，Windows 通过 SIGTERM）
        self._register_signal_handlers()

        self._started = True
        logger.info(f"=== {self.app_name} 启动完成 ===")

    async def shutdown(self) -> None:
        """关闭应用，逆序执行关闭回调。"""
        if not self._started:
            return

        logger.info(f"=== {self.app_name} 关闭中 ===")

        # 逆序执行关闭回调
        for handler in reversed(self._shutdown_handlers):
            try:
                result = handler()
                if asyncio.iscoroutine(result):
                    await result
            except Exception as e:
                logger.error(f"关闭回调异常: {e}")

        self._shutdown_handlers.clear()
        self._started = False
        logger.info(f"=== {self.app_name} 已关闭 ===")

    def add_shutdown_handler(self, handler: Callable) -> None:
        """注册关闭回调（按注册顺序逆序执行）。"""
        self._shutdown_handlers.append(handler)

    async def wait_for_shutdown(self) -> None:
        """等待关闭信号（用于常驻服务）。"""
        await self._shutdown_event.wait()

    def request_shutdown(self) -> None:
        """主动触发关闭。"""
        self._shutdown_event.set()

    async def __aenter__(self) -> "AppRunner":
        await self.startup()
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb) -> None:
        await self.shutdown()

    # ---------------------- 内部初始化方法 ----------------------

    async def _init_database(self) -> None:
        """初始化数据库连接。"""
        try:
            from ..core.db import init_db

            await init_db()
            logger.info("数据库已初始化")
            self.add_shutdown_handler(self._shutdown_database)
        except Exception as e:
            logger.error(f"数据库初始化失败: {e}")
            # C7：STATIC_CONFIG 无 env 属性，正确属性名为 environment
            if STATIC_CONFIG.environment == "production":
                raise

    async def _shutdown_database(self) -> None:
        """关闭数据库连接。"""
        try:
            from ..core.db import close_db

            await close_db()
            logger.info("数据库已关闭")
        except Exception as e:
            logger.error(f"关闭数据库异常: {e}")

    async def _init_redis(self) -> None:
        """初始化 Redis 连接。"""
        try:
            # C7 顺带修复：redis_client 无 init_redis 导出，实际入口为 get_redis
            from ..core.redis_client import get_redis

            await get_redis()
            logger.info("Redis 已初始化")
            self.add_shutdown_handler(self._shutdown_redis)
        except Exception as e:
            logger.error(f"Redis 初始化失败: {e}")
            if STATIC_CONFIG.environment == "production":
                raise

    async def _shutdown_redis(self) -> None:
        """关闭 Redis 连接。"""
        try:
            from ..core.redis_client import close_redis

            await close_redis()
            logger.info("Redis 已关闭")
        except Exception as e:
            logger.error(f"关闭 Redis 异常: {e}")

    async def _init_proxy_pool(self) -> None:
        """初始化代理池。"""
        try:
            from ..proxy.proxy_mixin import ProxyMixin

            await ProxyMixin.start_proxy_pool()
            logger.info("代理池已初始化")
            self.add_shutdown_handler(self._shutdown_proxy_pool)
        except Exception as e:
            logger.error(f"代理池初始化失败: {e}")

    async def _shutdown_proxy_pool(self) -> None:
        """关闭代理池。"""
        try:
            from ..proxy.proxy_mixin import ProxyMixin

            await ProxyMixin.stop_proxy_pool()
            logger.info("代理池已关闭")
        except Exception as e:
            logger.error(f"关闭代理池异常: {e}")

    def _register_signal_handlers(self) -> None:
        """注册信号处理，实现优雅关闭。"""
        try:
            loop = asyncio.get_running_loop()

            def _signal_handler(name: str) -> None:
                logger.info(f"收到 {name} 信号，准备关闭")
                self.request_shutdown()

            for sig in (signal.SIGINT, signal.SIGTERM):
                try:
                    loop.add_signal_handler(sig, _signal_handler, sig.name)
                    logger.debug(f"已注册信号处理: {sig.name}")
                except (NotImplementedError, RuntimeError):
                    # Windows 不支持 add_signal_handler
                    # 降级为 signal.signal
                    signal.signal(sig, lambda s, f: _signal_handler(s.name))
        except Exception as e:
            logger.warning(f"注册信号处理失败: {e}")


@asynccontextmanager
async def app_lifespan(
    app_name: str = "cookie-auto",
    enable_proxy_pool: bool = False,
    enable_db: bool = True,
    enable_redis: bool = True,
) -> AsyncIterator[AppRunner]:
    """应用生命周期上下文管理器。

    用法：
        async with app_lifespan("cookie-auto") as runner:
            await my_app()
    """
    runner = AppRunner(
        app_name=app_name,
        enable_proxy_pool=enable_proxy_pool,
        enable_db=enable_db,
        enable_redis=enable_redis,
    )
    try:
        await runner.startup()
        yield runner
    finally:
        await runner.shutdown()


__all__ = ["AppRunner", "app_lifespan"]
