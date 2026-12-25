"""APScheduler 定时任务调度。

设计要点：
- 每日凌晨 3 点：全量 Cookie 检测
- 每小时：数据校准（高频，发布后 24h 内）
- 每日 8 点：竞品监测
- 每 5 分钟：动态配置刷新
- 每 5 分钟：舆情扫描
- C8：在途任务登记，shutdown 时 gather(timeout=10) 收尾后再退出（不再裸退）
"""

from __future__ import annotations

import asyncio
import functools

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

from ..core.config import refresh_dynamic_config
from ..core.logger import logger
from .calibrate_worker import get_calibrate_worker
from .cookie_health_worker import get_cookie_health_worker

# C8：shutdown 时等待在途任务的最长时限（秒）
SHUTDOWN_DRAIN_TIMEOUT_SECONDS = 10


class SchedulerService:
    """定时任务调度器。"""

    def __init__(self) -> None:
        self._scheduler: AsyncIOScheduler | None = None
        # C8：在途任务引用集合（防 GC + 支撑 shutdown 排水）
        self._inflight_tasks: set[asyncio.Task] = set()

    async def start(self) -> None:
        """启动调度器。"""
        if self._scheduler is not None:
            logger.warning("调度器已启动")
            return

        self._scheduler = AsyncIOScheduler()

        # 每 5 分钟：动态配置刷新
        self._scheduler.add_job(
            functools.partial(self._run_tracked, "refresh_config", refresh_dynamic_config),
            IntervalTrigger(minutes=5),
            id="refresh_config",
            replace_existing=True,
        )

        # 每小时：数据校准（发布后 24h 内的高频校准）
        self._scheduler.add_job(
            functools.partial(self._run_tracked, "calibration_hourly", self._run_calibration),
            IntervalTrigger(hours=1),
            id="calibration_hourly",
            replace_existing=True,
        )

        # 每日凌晨 3 点：全量 Cookie 检测
        self._scheduler.add_job(
            functools.partial(
                self._run_tracked, "cookie_daily_check", self._run_cookie_full_check
            ),
            CronTrigger(hour=3, minute=0),
            id="cookie_daily_check",
            replace_existing=True,
        )

        # 每日 8 点：Cookie 池健康度检查（按平台）
        self._scheduler.add_job(
            functools.partial(
                self._run_tracked, "platform_health_check", self._run_platform_health_check
            ),
            CronTrigger(hour=8, minute=0),
            id="platform_health_check",
            replace_existing=True,
        )

        self._scheduler.start()
        logger.info("定时任务调度器已启动")

    async def stop(self) -> None:
        """停止调度器。

        C8：先停新任务入队，再收集在途 asyncio 任务统一 gather（上限 10 秒），
        超时未完成的强制取消 —— 替代原先 wait=False 裸退导致的任务腰斩。
        """
        if self._scheduler is None:
            return

        self._scheduler.shutdown(wait=False)
        self._scheduler = None

        pending = [t for t in self._inflight_tasks if not t.done()]
        if pending:
            logger.info(f"C8 排水：等待 {len(pending)} 个在途定时任务收尾（≤{SHUTDOWN_DRAIN_TIMEOUT_SECONDS}s）...")
            done, still_pending = await asyncio.wait(
                pending, timeout=SHUTDOWN_DRAIN_TIMEOUT_SECONDS
            )
            if still_pending:
                names = ", ".join(
                    t.get_coro().__name__ if t.get_coro() else repr(t) for t in still_pending
                )
                logger.warning(f"C8 排水超时，强制取消 {len(still_pending)} 个在途任务: {names}")
                for task in still_pending:
                    task.cancel()

        logger.info("定时任务调度器已停止")

    async def _run_tracked(self, job_name: str, fn) -> None:
        """执行定时任务并登记在途 Task（C8）。

        NOTE: 本协程由 APScheduler 在独立 Task 中运行，
        asyncio.current_task() 即该任务本身，登记后供 stop() 统一排水。
        """
        task = asyncio.current_task()
        if task is not None:
            self._inflight_tasks.add(task)
        try:
            await fn()
        except Exception as e:
            logger.error(f"定时任务 {job_name} 异常: {e}")
        finally:
            if task is not None:
                self._inflight_tasks.discard(task)

    async def _run_calibration(self) -> None:
        """执行数据校准。"""
        worker = get_calibrate_worker()
        count = await worker.run_calibration_cycle()
        logger.info(f"数据校准完成: 处理 {count} 条记录")

    async def _run_cookie_full_check(self) -> None:
        """执行全量 Cookie 检测。"""
        worker = get_cookie_health_worker()
        report = await worker.daily_full_check()
        logger.info(f"全量 Cookie 检测完成: {report}")

    async def _run_platform_health_check(self) -> None:
        """执行各平台 Cookie 池健康度检查。"""
        worker = get_cookie_health_worker()
        platforms = ["douyin", "xhs", "bilibili", "kuaishou", "tencent", "baijiahao", "tiktok", "youtube"]
        for platform in platforms:
            report = await worker.check_platform_health(platform)
            logger.info(f"平台 {platform} 健康度: {report}")


# 全局单例
_scheduler: SchedulerService | None = None


def get_scheduler() -> SchedulerService:
    """获取调度器单例。"""
    global _scheduler
    if _scheduler is None:
        _scheduler = SchedulerService()
    return _scheduler
