"""结构化日志模块（写入主项目 audit_logs 表）。

设计要点：
- 全量审计写主项目 audit_logs 表（决策确认）
- 所有发布/采集/监测/告警操作都记录
- 与主项目审计体系完全一致
- 使用 loguru 输出控制台日志
- 重要操作异步写入 audit_logs 表
"""

from __future__ import annotations

import asyncio
import sys
import uuid
from datetime import datetime, timezone
from typing import Any

from loguru import logger as _logger
from sqlalchemy import text


def _static_env() -> str:
    # 与 StaticConfig.environment 完全同源（PYTHON_ENV/NODE_ENV/development），
    # 此处必须直读环境变量：模块级求值时 config 尚未完成初始化（config<->logger 循环）
    import os
    return os.getenv('PYTHON_ENV', os.getenv('NODE_ENV', 'development'))



# 配置 loguru
_logger.remove()
_logger.add(
    sys.stdout,
    format="<green>{time:YYYY-MM-DD HH:mm:ss.SSS}</green> | <level>{level: <8}</level> | "
    "<cyan>{name}</cyan>:<cyan>{function}</cyan>:<cyan>{line}</cyan> - <level>{message}</level>",
    level="INFO" if _static_env() == "production" else "DEBUG",
    colorize=True,
)
_logger.add(
    "logs/cookie-auto-{time:YYYY-MM-DD}.log",
    format="{time:YYYY-MM-DD HH:mm:ss.SSS} | {level: <8} | {name}:{function}:{line} - {message}",
    level="DEBUG",
    rotation="100 MB",
    retention="30 days",
    compression="zip",
    encoding="utf-8",
)


# 审计日志异步写入队列（C9：maxsize=10000，满则丢弃并计数告警，防内存膨胀/背压阻塞业务）
_AUDIT_QUEUE_MAXSIZE = 10000
_audit_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=_AUDIT_QUEUE_MAXSIZE)

# C9：worker 任务引用保存到模块级变量（asyncio.Task 弱引用机制，不持引用会被 GC 中途回收）
_audit_worker_task: asyncio.Task | None = None
# C9：调度处置位 —— 与 worker 任务生命周期同步（创建置 True，任务退出置 False），
# 替代原先"只置位不复位"的裸布尔，防止 worker 崩溃后无法重启
_audit_worker_started = False
# C9：队列满丢弃计数
_audit_dropped_count = 0


async def _audit_log_worker() -> None:
    """审计日志异步写入 Worker。

    从队列消费审计事件，批量写入主项目 audit_logs 表。
    """
    from .db import get_session

    global _audit_worker_started

    batch: list[dict[str, Any]] = []
    while True:
        try:
            # 阻塞等待事件
            event = await _audit_queue.get()
            batch.append(event)

            # 收集最多 50 条或等待 1 秒
            while len(batch) < 50:
                try:
                    event = await asyncio.wait_for(_audit_queue.get(), timeout=1.0)
                    batch.append(event)
                except asyncio.TimeoutError:
                    break

            # 批量写入
            if batch:
                async with get_session() as session:
                    for log_entry in batch:
                        await session.execute(
                            text("""
                                INSERT INTO audit_logs
                                (id, user_id, action, resource_type, resource_id,
                                 details, ip_address, user_agent, created_at)
                                VALUES
                                (:id, :user_id, :action, :resource_type, :resource_id,
                                 :details, :ip_address, :user_agent, :created_at)
                            """),
                            {
                                "id": log_entry["id"],
                                "user_id": log_entry.get("user_id"),
                                "action": log_entry["action"],
                                "resource_type": log_entry.get("resource_type", "cookie_auto"),
                                "resource_id": log_entry.get("resource_id"),
                                "details": log_entry.get("details", {}),
                                "ip_address": log_entry.get("ip_address"),
                                "user_agent": log_entry.get("user_agent", "cookie-auto-subsystem"),
                                "created_at": log_entry["created_at"],
                            },
                        )
                    _logger.debug(f"已写入 {len(batch)} 条审计日志")

                batch.clear()

            _audit_queue.task_done()

        except Exception as e:
            _logger.error(f"审计日志写入失败: {e}")
            # 失败的批次丢弃（避免无限重试），但记录到本地日志
            batch.clear()


def start_audit_worker() -> None:
    """启动审计日志 Worker（在子系统启动时调用；幂等，崩溃后可重启）。"""
    global _audit_worker_started, _audit_worker_task
    if _audit_worker_started and _audit_worker_task is not None and not _audit_worker_task.done():
        return
    _audit_worker_started = True
    # C9：引用必须保存在模块级变量上，否则 Task 仅被事件循环弱引用、随时可能被 GC
    _audit_worker_task = asyncio.create_task(_audit_log_worker())


async def audit_log(
    action: str,
    resource_type: str = "cookie_auto",
    resource_id: str | None = None,
    user_id: str | None = None,
    details: dict[str, Any] | None = None,
    ip_address: str | None = None,
) -> None:
    """记录审计日志（异步写入主项目 audit_logs 表）。

    Args:
        action: 操作类型（如 publish / crawl / calibrate / cookie_login）
        resource_type: 资源类型（默认 cookie_auto）
        resource_id: 资源 ID
        user_id: 操作用户 ID（如有）
        details: 操作详情
        ip_address: 操作 IP
    """
    global _audit_dropped_count

    # C9：懒启动 —— CLI 入口等未显式调用 start_audit_worker 的场景自动补启
    if (
        not _audit_worker_started
        or _audit_worker_task is None
        or _audit_worker_task.done()
    ):
        start_audit_worker()

    log_entry = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "action": action,
        "resource_type": resource_type,
        "resource_id": resource_id,
        "details": details or {},
        "ip_address": ip_address,
        "user_agent": "cookie-auto-subsystem",
        "created_at": datetime.now(timezone.utc),
    }
    try:
        _audit_queue.put_nowait(log_entry)
    except asyncio.QueueFull:
        # C9：队列满直接丢弃并计数告警（绝不阻塞业务协程）
        _audit_dropped_count += 1
        if _audit_dropped_count == 1 or _audit_dropped_count % 1000 == 0:
            _logger.warning(
                f"审计日志队列已满(maxsize={_AUDIT_QUEUE_MAXSIZE})，"
                f"累计丢弃 {_audit_dropped_count} 条"
            )


# 导出 logger 实例
logger = _logger
