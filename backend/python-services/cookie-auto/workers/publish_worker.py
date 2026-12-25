"""发布 Worker（OAuth 失败时降级到 Cookie 发布）。

设计要点：
- 同步降级：OAuth 失败 → 同步调 Cookie（180s 超时）
- 能力边界：OAuth 不支持的操作直接走 Cookie
- 降级事件记录：独立 degradation_events 表
- 3 次退避重试：5/15/30 分钟
- B1：重试等待移出请求协程（API 层 create_task 后台执行并立即返回 accepted）
- B1：每次重试前续租任务锁；总重试时长上限 30 分钟
"""

from __future__ import annotations

import asyncio
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text

from ..core.config import get_dynamic_config
from ..core.db import get_session
from ..core.logger import audit_log, logger
from ..core.redis_client import (
    acquire_task_lock,
    publish_webhook_event,
    release_task_lock,
    renew_task_lock,
)
from ..uploaders.base_uploader import PublishResult, PublishTask
from ..uploaders.cookie_pool import get_cookie_pool


class PublishWorker:
    """发布 Worker（处理 Cookie 链路发布任务）。"""

    # B1：单次发布总重试等待时长上限（含所有退避等待）
    MAX_RETRY_WINDOW_SECONDS = 30 * 60

    async def execute_publish(self, task: PublishTask) -> PublishResult:
        """执行发布任务。

        流程：
        1. 检测 Cookie 有效性（实时检测）
        2. 失效则尝试同平台其他账号轮换
        3. 调用平台上传器执行发布
        4. 记录发布结果到 publish_records
        5. 失败时 3 次退避重试（B1：每次重试前续租锁，总时长上限 30 分钟）

        NOTE（B1）：本方法包含最长 30 分钟的退避等待，禁止在请求协程中直接调用；
        请使用下方 spawn_background_publish 放入后台任务。
        """
        start_time = time.time()
        logger.info(f"开始发布: platform={task.platform} account={task.account}")

        # 获取任务锁（返回 owner token，用于续租与安全释放）
        lock_key = f"publish:{task.task_id}"
        owner_token = await acquire_task_lock(lock_key, ttl=1800)
        if not owner_token:
            return PublishResult(
                success=False,
                error_message="任务已被锁定",
                duration_ms=int((time.time() - start_time) * 1000),
            )

        try:
            # 检测 Cookie 有效性 + 轮换
            cookie_pool = get_cookie_pool()
            account = task.account
            is_valid = await cookie_pool.check_cookie_realtime(task.platform, account)

            if not is_valid:
                # 尝试同平台其他账号轮换
                alt_account = await cookie_pool.find_alternative_account(
                    task.platform, account, task.group_id
                )
                if not alt_account:
                    await self._notify_cookie_all_invalid(task)
                    return PublishResult(
                        success=False,
                        error_message=f"无可用 Cookie: platform={task.platform}",
                        duration_ms=int((time.time() - start_time) * 1000),
                    )
                account = alt_account
                logger.info(f"已轮换到账号: {account}")

            # 获取 Cookie 数据
            cookie_json = await self._get_cookie_data(task.platform, account)
            if not cookie_json:
                return PublishResult(
                    success=False,
                    error_message=f"Cookie 数据不存在: {task.platform}:{account}",
                    duration_ms=int((time.time() - start_time) * 1000),
                )

            # FIX-6：通知主项目发布开始（补齐 publish_started 事件）
            await self._notify_publish_started(task, account)

            # 调用平台上传器执行发布（带重试 + 锁续租）
            result = await self._publish_with_retry(
                task, account, cookie_json, start_time, lock_key, owner_token
            )

            # 更新发布时间（用于轮换排序）
            if result.success:
                await cookie_pool.update_publish_time(task.platform, account)

            # 记录发布结果
            await self._record_publish_result(task, account, result)

            # Webhook 通知主项目
            await self._notify_publish_result(task, account, result)

            return result

        finally:
            await release_task_lock(lock_key, owner_token)

    async def _publish_with_retry(
        self,
        task: PublishTask,
        account: str,
        cookie_json: str,
        start_time: float,
        lock_key: str,
        owner_token: str,
    ) -> PublishResult:
        """带重试的发布（3 次退避 5/15/30 分钟，总时长上限 30 分钟）。

        B1：
        - 每次重试等待前用 SET XX EX 语义的 Lua 续租任务锁（防长任务被过期）
        - 续租失败（锁被他人接管）立即终止
        - 累计等待超过 MAX_RETRY_WINDOW_SECONDS 则放弃剩余重试
        """
        config = await get_dynamic_config()
        max_retries = config.cookie_retry_count
        retry_intervals = config.cookie_retry_intervals_minutes

        last_error = None
        for attempt in range(max_retries + 1):
            try:
                # 真实调用平台上传器（通过 UploaderRegistry 路由）
                result = await self._call_platform_publish(task, cookie_json)

                if result.success:
                    return result

                last_error = result.error_message
                logger.warning(f"发布失败 attempt={attempt + 1}: {last_error}")

            except Exception as e:
                last_error = str(e)
                logger.error(f"发布异常 attempt={attempt + 1}: {e}")

            # 还有重试机会则等待（先校验时长预算，再续租锁，最后休眠）
            if attempt < max_retries:
                wait_minutes = retry_intervals[min(attempt, len(retry_intervals) - 1)]
                wait_seconds = wait_minutes * 60
                elapsed = time.time() - start_time
                if elapsed + wait_seconds > self.MAX_RETRY_WINDOW_SECONDS:
                    logger.warning(
                        f"发布重试累计时长将超上限 "
                        f"{self.MAX_RETRY_WINDOW_SECONDS // 60} 分钟"
                        f"（elapsed={elapsed:.0f}s next_wait={wait_seconds}s），停止重试"
                    )
                    break

                # B1：重试前续租任务锁（仅持有人可续租，原子 Lua）
                renewed = await renew_task_lock(lock_key, owner_token, ttl=1800)
                if not renewed:
                    logger.error(f"任务锁续租失败（已被他人接管或过期）: {lock_key}")
                    break

                logger.info(f"等待 {wait_minutes} 分钟后重试...")
                await asyncio.sleep(wait_seconds)

        return PublishResult(
            success=False,
            error_message=f"重试 {max_retries} 次后仍失败: {last_error}",
            duration_ms=int((time.time() - start_time) * 1000),
        )

    async def _call_platform_publish(
        self,
        task: PublishTask,
        cookie_json: str,
    ) -> PublishResult:
        """调用平台上传器执行发布（通过 UploaderRegistry 路由）。

        路由逻辑：
        1. 从 UploaderRegistry 获取平台上传器实例
        2. 调用 uploader.publish(task, cookie_json)
        3. 失败时由上层 _publish_with_retry 处理重试
        """
        from ..uploaders.registry import get_uploader_registry

        registry = get_uploader_registry()
        uploader = registry.get_uploader(task.platform)

        if uploader is None:
            logger.error(f"平台 {task.platform} 未注册上传器")
            return PublishResult(
                success=False,
                error_message=f"平台 {task.platform} 未注册上传器",
            )

        try:
            result = await uploader.publish(task, cookie_json)
            logger.info(
                f"发布完成 platform={task.platform} account={task.account} "
                f"success={result.success} duration={result.duration_ms}ms"
            )
            return result
        except Exception as exc:
            logger.error(
                f"上传器执行异常 platform={task.platform}: {exc}",
                exc_info=True,
            )
            return PublishResult(
                success=False,
                error_message=f"上传器执行异常: {exc}",
            )

    async def _record_publish_result(
        self,
        task: PublishTask,
        account: str,
        result: PublishResult,
    ) -> None:
        """记录发布结果到 cookie_publish_records 表。

        FIX-4：表名统一为 cookie_publish_records。
        FIX-12：content_id 字段存 task.content_id 而非 task.task_id。
        """
        publish_id = str(uuid.uuid4())
        async with get_session() as session:
            await session.execute(
                text("""
                    INSERT INTO cookie_publish_records
                    (id, source, cookie_id, platform, account_name, content_id,
                     video_path, title, tags, publish_strategy, scheduled_at,
                     published_at, status, platform_content_id, platform_content_url,
                     error_message, retry_count, created_at)
                    VALUES
                    (:id, 'cookie_auto', :cookie_id, :platform, :account, :content_id,
                     :video_path, :title, :tags, :strategy, :scheduled_at,
                     :published_at, :status, :platform_content_id, :platform_content_url,
                     :error_message, :retry_count, :created_at)
                """),
                {
                    "id": publish_id,
                    "cookie_id": None,
                    "platform": task.platform,
                    "account": account,
                    "content_id": task.content_id,  # FIX-12：存 content_id 而非 task_id
                    "video_path": task.video_path,
                    "title": task.title,
                    "tags": task.tags or [],
                    "strategy": "immediate" if not task.scheduled_at else "scheduled",
                    "scheduled_at": task.scheduled_at,
                    "published_at": datetime.now(timezone.utc) if result.success else None,
                    "status": "success" if result.success else "failed",
                    "platform_content_id": result.platform_content_id,
                    "platform_content_url": result.platform_content_url,
                    "error_message": result.error_message,
                    "retry_count": 0,
                    "created_at": datetime.now(timezone.utc),
                },
            )

        await audit_log(
            action="publish_completed",
            resource_type="publish_record",
            resource_id=publish_id,
            details={
                "platform": task.platform,
                "account": account,
                "success": result.success,
                "error": result.error_message,
            },
        )

    async def _notify_publish_started(
        self,
        task: PublishTask,
        account: str,
    ) -> None:
        """通过 Webhook 通知主项目发布开始（FIX-6：补齐 publish_started 事件）。"""
        await publish_webhook_event(
            "publish_started",
            {
                "task_id": task.task_id,
                "platform": task.platform,
                "account": account,
                "publish_source": "cookie",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

    async def _notify_publish_result(
        self,
        task: PublishTask,
        account: str,
        result: PublishResult,
    ) -> None:
        """通过 Webhook 通知主项目发布结果。

        FIX-1：事件名统一为下划线，与 webhook-receiver.service.ts 契约一致。
        """
        event_type = "publish_success" if result.success else "publish_failed"
        await publish_webhook_event(
            event_type,
            {
                "task_id": task.task_id,
                "platform": task.platform,
                "account": account,
                "success": result.success,
                "platform_content_id": result.platform_content_id,
                "platform_content_url": result.platform_content_url,
                "error_message": result.error_message,
                "duration_ms": result.duration_ms,
                "publish_source": "cookie",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

    async def _notify_cookie_all_invalid(self, task: PublishTask) -> None:
        """通知所有 Cookie 失效。

        FIX-1：事件名统一为下划线。
        """
        await publish_webhook_event(
            "cookie_check_invalid",
            {
                "platform": task.platform,
                "account": task.account,
                "original_account": task.account,
                "task_id": task.task_id,
                "reason": "all_cookies_invalid",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

    async def _get_cookie_data(self, platform: str, account: str) -> str | None:
        """获取 Cookie JSON 数据（A3：静态密文自动解密，历史明文原样返回）。"""
        from ..core.crypto import decrypt_cookie_json_or_passthrough

        async with get_session() as session:
            result = await session.execute(
                text("""
                    SELECT cookie_json FROM cookies
                    WHERE platform = :platform AND account_name = :account
                    LIMIT 1
                """),
                {"platform": platform, "account": account},
            )
            row = result.fetchone()
            if not row:
                return None
            # 解密失败（无前缀）视为历史明文原样返回；明文绝不写入日志
            return decrypt_cookie_json_or_passthrough(row[0])[0] or None


# 全局单例
_publish_worker: PublishWorker | None = None


def get_publish_worker() -> PublishWorker:
    """获取发布 Worker 单例。"""
    global _publish_worker
    if _publish_worker is None:
        _publish_worker = PublishWorker()
    return _publish_worker


# ============================================================================
# B1：后台发布任务管理（重试等待移出请求协程）
# ============================================================================

# 在途后台任务集合（强引用防 GC；完成自动剔除，C8 shutdown 时统一 gather）
_background_publish_tasks: set[asyncio.Task] = set()

# 任务状态注册表（task_id -> status），支撑 accepted 应答后的查询语义
_task_status: dict[str, str] = {}


def spawn_background_publish(task: PublishTask) -> asyncio.Task:
    """将发布任务放入后台执行（B1）。

    API 层调用后应立即返回 {"status": "accepted", ...}，
    真实结果通过 webhook（publish_success / publish_failed）回推主项目。
    """
    bg_task = asyncio.create_task(get_publish_worker().execute_publish(task))
    _background_publish_tasks.add(bg_task)
    _task_status[task.task_id] = "accepted"
    logger.info(f"发布任务已转入后台: task_id={task.task_id} platform={task.platform}")

    def _on_done(done: asyncio.Task) -> None:
        _background_publish_tasks.discard(done)
        if done.cancelled():
            _task_status[task.task_id] = "cancelled"
            return
        exc = done.exception()
        if exc is not None:
            _task_status[task.task_id] = f"error: {type(exc).__name__}"
            return
        result: PublishResult = done.result()
        _task_status[task.task_id] = "success" if result.success else "failed"

    bg_task.add_done_callback(_on_done)
    return bg_task


def get_pending_background_tasks() -> list[asyncio.Task]:
    """获取所有未完成的后台发布任务（供 C8 shutdown 时统一等待）。"""
    return [t for t in _background_publish_tasks if not t.done()]


def get_background_publish_status(task_id: str) -> str | None:
    """查询后台发布任务状态（保留任务查询端点语义）。"""
    return _task_status.get(task_id)
