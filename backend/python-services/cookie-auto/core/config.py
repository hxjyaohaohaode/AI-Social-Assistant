"""Cookie 自动化子系统配置模块。

设计要点：
- 全部配置从主项目 PG 的 configs 表读取（决策确认）
- 5 分钟定时刷新（决策确认）
- 启动时一次性读取 + 定时刷新
- 运营修改配置后最多 5 分钟生效
"""

from __future__ import annotations

import asyncio
import os
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

# NOTE(Task 6.1.3): get_session 改为 refresh_dynamic_config 内延迟导入 ——
# 顶层互相导入（config -> db -> config.STATIC_CONFIG）形成循环，导致服务任何入口不可启动
from .logger import logger


# ============================================================================
# 静态配置（环境变量，启动时读取，不动态刷新）
# ============================================================================

def _main_project_api_url() -> str:
    explicit = os.getenv("MAIN_PROJECT_API_URL", "").strip()
    if explicit:
        return explicit
    hostport = os.getenv("MAIN_PROJECT_HOSTPORT", "").strip()
    return f"http://{hostport}" if hostport else "http://localhost:3000"

@dataclass(frozen=True)
class StaticConfig:
    """静态配置：环境变量读取，进程启动时确定，不动态刷新。"""

    # 主项目数据库（与主项目共享 PG）
    database_url: str = os.getenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/db")

    # Redis（与主项目共享 Redis）
    redis_url: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")

    # 主项目内部 API（用于调用主项目 AI 接口）
    main_project_api_url: str = field(default_factory=_main_project_api_url)
    main_project_internal_token: str = os.getenv(
        "COOKIE_AUTO_INTERNAL_TOKEN",
        os.getenv("MAIN_PROJECT_INTERNAL_TOKEN", ""),
    )

    # mTLS 证书路径
    mtls_cert_path: str = os.getenv("MTLS_CERT_PATH", "./certs/client.crt")
    mtls_key_path: str = os.getenv("MTLS_KEY_PATH", "./certs/client.key")
    mtls_ca_path: str = os.getenv("MTLS_CA_PATH", "./certs/ca.crt")

    # Webhook HMAC 密钥
    webhook_hmac_secret: str = os.getenv(
        "COOKIE_AUTO_WEBHOOK_SECRET",
        os.getenv("WEBHOOK_HMAC_SECRET", ""),
    )

    # Chromium 路径（C11：与 Dockerfile 内 /usr/local/bin/chromium 符号链接对齐）
    chromium_path: str = os.getenv("CHROMIUM_PATH", "/usr/local/bin/chromium")
    chromium_headless: bool = os.getenv("CHROMIUM_HEADLESS", "true").lower() == "true"

    # 子系统监听端口（D1：COOKIE_AUTO_PORT 优先，回退 $PORT，再回退 3010）
    api_port: int = int(os.getenv("COOKIE_AUTO_PORT") or os.getenv("PORT") or "3010")

    # 时区
    timezone: str = os.getenv("TZ", "Asia/Shanghai")

    # 运行环境
    environment: str = os.getenv("PYTHON_ENV", os.getenv("NODE_ENV", "development"))


STATIC_CONFIG = StaticConfig()


# ============================================================================
# 动态配置（5 分钟从 PG 刷新）
# ============================================================================

@dataclass
class DynamicConfig:
    """动态配置：从主项目 PG configs 表读取，5 分钟刷新一次。"""

    # 数据校准频率（发布后 24h 内每小时一次）
    calibration_high_frequency_hours: int = 1
    calibration_high_frequency_duration_hours: int = 24
    calibration_low_frequency_days: int = 1
    calibration_total_days: int = 30

    # 数据差异告警阈值（>20% 触发告警）
    data_discrepancy_threshold: float = 0.20

    # OAuth 失败降级超时（180 秒）
    oauth_degradation_timeout_seconds: int = 180

    # 矩阵分组调度间隔（严格间隔 2/4/8h）
    main_account_interval_hours: int = 2
    sub_account_interval_hours: int = 4
    layman_account_interval_hours: int = 8

    # Cookie 失效重试次数（3 次退避重试 5/15/30 分钟）
    cookie_retry_count: int = 3
    cookie_retry_intervals_minutes: list[int] = field(default_factory=lambda: [5, 15, 30])

    # 任务并发（平台级并发，最多 8 平台同时）
    max_concurrent_tasks_per_platform: int = 1
    max_total_concurrent_tasks: int = 8

    # 资源配额（render 免费版 512MB）
    max_memory_mb: int = 450  # 超过则 GC
    max_task_duration_minutes: int = 30  # 任务最大执行时间

    # 数据保留周期（天，0 表示永久）
    snapshot_retention_days: int = 90
    crawl_result_retention_days: int = 30
    degradation_event_retention_days: int = 365
    audit_log_retention_days: int = 0  # 永久

    # 告警通道开关
    alert_websocket_enabled: bool = True
    alert_assistant_enabled: bool = True
    alert_email_enabled: bool = False
    alert_im_enabled: bool = False  # 企业微信/钉钉

    # 平台能力边界默认值（True=OAuth 支持，False=走 Cookie）
    platform_oauth_capabilities: dict[str, dict[str, bool]] = field(default_factory=lambda: {
        "douyin": {"publish": True, "fetch_data": True, "comments": False, "competitor": False},
        "xhs": {"publish": True, "fetch_data": True, "comments": False, "competitor": False},
        "bilibili": {"publish": False, "fetch_data": False, "comments": False, "competitor": False},
        "kuaishou": {"publish": False, "fetch_data": False, "comments": False, "competitor": False},
        "tencent": {"publish": False, "fetch_data": False, "comments": False, "competitor": False},
        "baijiahao": {"publish": False, "fetch_data": False, "comments": False, "competitor": False},
        "tiktok": {"publish": False, "fetch_data": False, "comments": False, "competitor": False},
        "youtube": {"publish": False, "fetch_data": False, "comments": False, "competitor": False},
    })

    # 最后刷新时间
    last_refreshed_at: Optional[datetime] = None


# 全局动态配置实例
_DYNAMIC_CONFIG = DynamicConfig()
_CONFIG_LOCK = asyncio.Lock()


async def load_dynamic_config(session: AsyncSession) -> DynamicConfig:
    """从主项目 PG configs 表读取动态配置。

    配置表结构（与主项目约定）：
        key: 配置项名（如 'cookie_auto.calibration.frequency_hours'）
        value: JSON 字符串
        category: 'cookie_auto'
    """
    try:
        result = await session.execute(
            text("SELECT key, value FROM configs WHERE category = 'cookie_auto'")
        )
        rows = result.fetchall()

        config = DynamicConfig()
        for row in rows:
            key, value = row[0], row[1]
            # 解析 JSON 值并映射到 config 字段
            await _apply_config_value(config, key, value)

        config.last_refreshed_at = datetime.now(timezone.utc)
        return config
    except Exception as e:
        logger.warning(f"从 PG 加载动态配置失败，使用默认值: {e}")
        return _DYNAMIC_CONFIG


async def _apply_config_value(config: DynamicConfig, key: str, value: Any) -> None:
    """将 PG 中的配置值应用到 DynamicConfig 实例。"""
    mapping = {
        "cookie_auto.calibration.high_frequency_hours": "calibration_high_frequency_hours",
        "cookie_auto.calibration.high_frequency_duration_hours": "calibration_high_frequency_duration_hours",
        "cookie_auto.calibration.low_frequency_days": "calibration_low_frequency_days",
        "cookie_auto.calibration.total_days": "calibration_total_days",
        "cookie_auto.alert.discrepancy_threshold": "data_discrepancy_threshold",
        "cookie_auto.degradation.timeout_seconds": "oauth_degradation_timeout_seconds",
        "cookie_auto.schedule.main_interval_hours": "main_account_interval_hours",
        "cookie_auto.schedule.sub_interval_hours": "sub_account_interval_hours",
        "cookie_auto.schedule.layman_interval_hours": "layman_account_interval_hours",
        "cookie_auto.cookie.retry_count": "cookie_retry_count",
        "cookie_auto.concurrency.max_per_platform": "max_concurrent_tasks_per_platform",
        "cookie_auto.concurrency.max_total": "max_total_concurrent_tasks",
        "cookie_auto.resource.max_memory_mb": "max_memory_mb",
        "cookie_auto.resource.max_task_duration_minutes": "max_task_duration_minutes",
        "cookie_auto.retention.snapshot_days": "snapshot_retention_days",
        "cookie_auto.retention.crawl_days": "crawl_result_retention_days",
        "cookie_auto.retention.degradation_days": "degradation_event_retention_days",
        "cookie_auto.retention.audit_days": "audit_log_retention_days",
        "cookie_auto.alert.websocket_enabled": "alert_websocket_enabled",
        "cookie_auto.alert.assistant_enabled": "alert_assistant_enabled",
        "cookie_auto.alert.email_enabled": "alert_email_enabled",
        "cookie_auto.alert.im_enabled": "alert_im_enabled",
    }

    field_name = mapping.get(key)
    if not field_name:
        return

    try:
        current_value = getattr(config, field_name)
        if isinstance(current_value, bool):
            setattr(config, field_name, str(value).lower() in ("true", "1", "yes"))
        elif isinstance(current_value, int):
            setattr(config, field_name, int(value))
        elif isinstance(current_value, float):
            setattr(config, field_name, float(value))
        elif isinstance(current_value, list):
            setattr(config, field_name, value if isinstance(value, list) else [value])
        elif isinstance(current_value, dict):
            setattr(config, field_name, value if isinstance(value, dict) else current_value)
        else:
            setattr(config, field_name, value)
    except (ValueError, TypeError) as e:
        logger.warning(f"应用配置值失败 key={key} value={value}: {e}")


async def get_dynamic_config() -> DynamicConfig:
    """获取当前动态配置（只读）。"""
    return _DYNAMIC_CONFIG


async def refresh_dynamic_config() -> None:
    """定时刷新动态配置（每 5 分钟一次）。

    由 APScheduler 定时调用。
    """
    global _DYNAMIC_CONFIG
    from .db import get_session  # 延迟导入：打破 config <-> db 顶层循环（见文件头 NOTE）
    async with _CONFIG_LOCK:
        try:
            async with get_session() as session:
                new_config = await load_dynamic_config(session)
                _DYNAMIC_CONFIG = new_config
                logger.info(f"动态配置已刷新: last_refreshed_at={new_config.last_refreshed_at}")
        except Exception as e:
            logger.error(f"刷新动态配置失败: {e}")


@asynccontextmanager
async def config_refresh_scheduler():
    """配置刷新调度器：启动时立即刷新一次，之后每 5 分钟刷新一次。

    用法：
        async with config_refresh_scheduler():
            # 子系统主循环
            await run_main_loop()
    """
    from apscheduler.schedulers.asyncio import AsyncIOScheduler
    from apscheduler.triggers.interval import IntervalTrigger

    scheduler = AsyncIOScheduler()
    # 启动时立即刷新一次
    scheduler.add_job(refresh_dynamic_config, "date")
    # 每 5 分钟刷新一次（决策确认）
    scheduler.add_job(
        refresh_dynamic_config,
        IntervalTrigger(minutes=5),
        id="refresh_dynamic_config",
        replace_existing=True,
    )
    scheduler.start()
    try:
        yield
    finally:
        scheduler.shutdown(wait=False)
