"""Cookie 健康检测 Worker。

设计要点：
- 发布/采集前实时检测（带 5 分钟缓存）
- 失效时触发轮换
- 全部失效时通知运营生成二维码
- 每日全量扫描（凌晨 3 点）
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import text

from ..core.db import get_session
from ..core.logger import audit_log, logger
from ..core.redis_client import publish_webhook_event
from ..uploaders.cookie_pool import get_cookie_pool


class CookieHealthWorker:
    """Cookie 健康检测 Worker。"""

    async def daily_full_check(self) -> dict:
        """每日全量 Cookie 检测（凌晨 3 点由 scheduler 调用）。

        Returns:
            检测报告
        """
        logger.info("开始每日全量 Cookie 检测")

        async with get_session() as session:
            result = await session.execute(
                text("SELECT platform, account_name FROM cookies")
            )
            all_cookies = [(row[0], row[1]) for row in result.fetchall()]

        total = len(all_cookies)
        valid_count = 0
        invalid_count = 0
        invalid_list: list[dict] = []

        cookie_pool = get_cookie_pool()

        for platform, account in all_cookies:
            try:
                is_valid = await cookie_pool.check_cookie_realtime(
                    platform, account, force_refresh=True
                )
                if is_valid:
                    valid_count += 1
                else:
                    invalid_count += 1
                    invalid_list.append({"platform": platform, "account": account})
            except Exception as e:
                logger.error(f"检测 Cookie 异常 {platform}:{account}: {e}")
                invalid_count += 1
                invalid_list.append({
                    "platform": platform,
                    "account": account,
                    "error": str(e),
                })

        report = {
            "total": total,
            "valid": valid_count,
            "invalid": invalid_count,
            "invalid_list": invalid_list,
            "checked_at": datetime.now(timezone.utc).isoformat(),
        }

        # 通知主项目
        await publish_webhook_event("cookie-health-report", report)

        await audit_log(
            action="cookie_daily_check",
            resource_type="cookie_pool",
            details=report,
        )

        logger.info(f"每日 Cookie 检测完成: {report}")
        return report

    async def check_platform_health(self, platform: str) -> dict:
        """检查单个平台的 Cookie 池健康度。"""
        async with get_session() as session:
            result = await session.execute(
                text("""
                    SELECT
                        COUNT(*) as total,
                        COUNT(CASE WHEN status = 'valid' THEN 1 END) as valid,
                        COUNT(CASE WHEN status = 'invalid' THEN 1 END) as invalid,
                        COUNT(CASE WHEN status = 'expired' THEN 1 END) as expired,
                        COUNT(CASE WHEN status = 'refreshing' THEN 1 END) as refreshing
                    FROM cookies WHERE platform = :platform
                """),
                {"platform": platform},
            )
            row = result.fetchone()
            if not row:
                return {"platform": platform, "total": 0}

            total, valid, invalid, expired, refreshing = row
            valid_rate = (valid / total) if total > 0 else 0

            # 可用率 < 50% 告警
            if total > 0 and valid_rate < 0.5:
                await publish_webhook_event(
                    "alert-cookie-pool-low",
                    {
                        "platform": platform,
                        "total": total,
                        "valid": valid,
                        "valid_rate": valid_rate,
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    },
                )

            return {
                "platform": platform,
                "total": total,
                "valid": valid,
                "invalid": invalid,
                "expired": expired,
                "refreshing": refreshing,
                "valid_rate": valid_rate,
            }


# 全局单例
_cookie_health_worker: CookieHealthWorker | None = None


def get_cookie_health_worker() -> CookieHealthWorker:
    """获取 Cookie 健康 Worker 单例。"""
    global _cookie_health_worker
    if _cookie_health_worker is None:
        _cookie_health_worker = CookieHealthWorker()
    return _cookie_health_worker
