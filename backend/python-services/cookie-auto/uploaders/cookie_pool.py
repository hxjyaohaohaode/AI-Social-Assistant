"""Cookie 池管理（实时检测+失败降级+轮换）。

设计要点：
- 实时检测：发布/采集前检测 Cookie 有效性（5 分钟内缓存）
- 失败降级：Cookie 失效时跳过该账号+记录+通知主项目
- 同平台轮换：失效时尝试同分组其他账号（按 last_publish_at 排序）
- Cookie 刷新：失效后生成二维码推送给运营扫码
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import text

from ..core.crypto import (
    decrypt_cookie_json_or_passthrough,
    encrypt_cookie_json_for_storage,
)
from ..core.db import get_session
from ..core.logger import audit_log, logger
from ..core.redis_client import RedisKeys, get_cookie_cache, invalidate_cookie_cache, set_cookie_cache


# Cookie 状态
COOKIE_STATUS_VALID = "valid"
COOKIE_STATUS_INVALID = "invalid"
COOKIE_STATUS_EXPIRED = "expired"
COOKIE_STATUS_REFRESHING = "refreshing"
COOKIE_STATUS_UNKNOWN = "unknown"


class CookiePool:
    """Cookie 池管理器。"""

    async def check_cookie_realtime(
        self,
        platform: str,
        account: str,
        force_refresh: bool = False,
    ) -> bool:
        """实时检测 Cookie 有效性（带 5 分钟缓存）。

        Args:
            platform: 平台名
            account: 账号名
            force_refresh: 强制刷新缓存

        Returns:
            True=有效，False=失效
        """
        # 检查缓存（5 分钟内）
        if not force_refresh:
            cached = await get_cookie_cache(platform, account)
            if cached == "valid":
                return True
            if cached == "invalid":
                return False

        # 从 DB 读取 Cookie 状态
        async with get_session() as session:
            result = await session.execute(
                text("""
                    SELECT status, last_check_at, cookie_json
                    FROM cookies
                    WHERE platform = :platform AND account_name = :account
                    LIMIT 1
                """),
                {"platform": platform, "account": account},
            )
            row = result.fetchone()
            if not row:
                logger.warning(f"Cookie 不存在: platform={platform} account={account}")
                return False

            status, last_check_at, stored_cookie_json = row

            # A3：读取时解密（历史明文原样返回，并触发自愈迁移写回密文）
            cookie_json, _was_cipher = decrypt_cookie_json_or_passthrough(stored_cookie_json)
            if not _was_cipher and cookie_json:
                # 自愈迁移：读到历史明文 → 立即加密写回（失败不阻断检测流程）
                await self._migrate_plaintext_to_encrypted(platform, account, cookie_json)

            # 如果 5 分钟内检测过，使用缓存结果
            if not force_refresh and last_check_at and status != COOKIE_STATUS_UNKNOWN:
                cache_age = datetime.now(timezone.utc) - last_check_at.replace(tzinfo=timezone.utc)
                if cache_age < timedelta(minutes=5):
                    await set_cookie_cache(platform, account, status, ttl=300)
                    return status == COOKIE_STATUS_VALID

            # 调用平台特定 check 接口（实际检测）
            is_valid = await self._call_platform_check(platform, account, cookie_json)

            # 更新 DB 状态
            new_status = COOKIE_STATUS_VALID if is_valid else COOKIE_STATUS_INVALID
            await session.execute(
                text("""
                    UPDATE cookies
                    SET status = :status, last_check_at = :now
                    WHERE platform = :platform AND account_name = :account
                """),
                {
                    "status": new_status,
                    "now": datetime.now(timezone.utc),
                    "platform": platform,
                    "account": account,
                },
            )

            # 缓存结果
            await set_cookie_cache(platform, account, new_status, ttl=300)
            return is_valid

    async def _migrate_plaintext_to_encrypted(
        self, platform: str, account: str, plaintext_cookie_json: str
    ) -> None:
        """自愈迁移：把历史明文 cookie_json 加密后写回（A3）。

        失败仅告警不抛出 —— 迁移是尽力而为，不得阻断业务主流程。
        """
        try:
            encrypted = encrypt_cookie_json_for_storage(plaintext_cookie_json)
            async with get_session() as session:
                await session.execute(
                    text("""
                        UPDATE cookies
                        SET cookie_json = :cookie_json, updated_at = :now
                        WHERE platform = :platform AND account_name = :account
                          AND NOT (cookie_json LIKE 'enc:v1:%')
                    """),
                    {
                        "cookie_json": encrypted,
                        "now": datetime.now(timezone.utc),
                        "platform": platform,
                        "account": account,
                    },
                )
            logger.info(f"Cookie 明文已自愈迁移为密文: platform={platform} account={account}")
        except Exception as exc:
            logger.warning(f"Cookie 自愈迁移失败（不影响业务）: platform={platform} account={account} err={exc}")

    async def find_alternative_account(
        self,
        platform: str,
        exclude_account: str,
        group_id: str | None = None,
    ) -> str | None:
        """同平台其他账号轮换。

        选择策略：按 last_publish_at 升序排序（优先使用最久未发布的账号）
        """
        async with get_session() as session:
            query = """
                SELECT account_name FROM cookies
                WHERE platform = :platform
                  AND account_name != :exclude
                  AND status = 'valid'
            """
            params: dict[str, Any] = {"platform": platform, "exclude": exclude_account}

            if group_id:
                query += " AND group_id = :group_id"
                params["group_id"] = group_id

            query += " ORDER BY last_publish_at ASC NULLS FIRST LIMIT 1"

            result = await session.execute(text(query), params)
            row = result.fetchone()
            return row[0] if row else None

    async def refresh_cookie(self, platform: str, account: str) -> str | None:
        """Cookie 失效时触发刷新（生成二维码推送给运营）。

        Returns:
            二维码内容（URL/Base64）或 None
        """
        # 标记为 refreshing 状态
        async with get_session() as session:
            await session.execute(
                text("""
                    UPDATE cookies
                    SET status = 'refreshing'
                    WHERE platform = :platform AND account_name = :account
                """),
                {"platform": platform, "account": account},
            )

        # 失效缓存
        await invalidate_cookie_cache(platform, account)

        # 调用平台特定 login 接口生成二维码
        # 实际实现需要调用 social-auto-upload 的 login 逻辑
        qr_code = await self._call_platform_login(platform, account)

        # 通过 Webhook 通知主项目（推送二维码给运营）
        from ..core.redis_client import publish_webhook_event
        await publish_webhook_event(
            "cookie-refresh-needed",
            {
                "platform": platform,
                "account": account,
                "qr_code": qr_code,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

        # 记录审计日志
        await audit_log(
            action="cookie_refresh_triggered",
            resource_type="cookie",
            resource_id=f"{platform}:{account}",
            details={"qr_code_generated": bool(qr_code)},
        )

        return qr_code

    async def save_cookie(
        self,
        platform: str,
        account: str,
        cookie_json: str,
        group_id: str | None = None,
        tags: list[str] | None = None,
    ) -> str:
        """保存 Cookie（扫码登录成功后调用）。

        Returns:
            Cookie 记录 ID
        """
        cookie_id = str(uuid.uuid4())
        # A3：入库前静态加密（幂等，已是密文不重复包裹）
        stored_cookie_json = encrypt_cookie_json_for_storage(cookie_json)
        async with get_session() as session:
            await session.execute(
                text("""
                    INSERT INTO cookies
                    (id, platform, account_name, cookie_json, status, group_id, tags,
                     last_check_at, created_at, updated_at)
                    VALUES
                    (:id, :platform, :account, :cookie_json, 'valid', :group_id, :tags,
                     :now, :now, :now)
                    ON CONFLICT (platform, account_name) DO UPDATE
                    SET cookie_json = :cookie_json,
                        status = 'valid',
                        last_check_at = :now,
                        updated_at = :now
                """),
                {
                    "id": cookie_id,
                    "platform": platform,
                    "account": account,
                    "cookie_json": stored_cookie_json,
                    "group_id": group_id,
                    "tags": tags or [],
                    # cookies 表时间列为 TIMESTAMP WITHOUT TIME ZONE，
                    # asyncpg 严格类型拒绝 aware datetime → 统一剥离 tzinfo（UTC 语义）
                    "now": datetime.now(timezone.utc).replace(tzinfo=None),
                },
            )

        # 更新缓存
        await set_cookie_cache(platform, account, "valid", ttl=300)

        await audit_log(
            action="cookie_saved",
            resource_type="cookie",
            resource_id=cookie_id,
            details={"platform": platform, "account": account},
        )

        return cookie_id

    async def get_valid_cookies_in_group(
        self,
        platform: str,
        group_id: str,
    ) -> list[dict[str, Any]]:
        """获取分组内指定平台的所有有效 Cookie。"""
        async with get_session() as session:
            result = await session.execute(
                text("""
                    SELECT id, account_name, cookie_json, last_publish_at
                    FROM cookies
                    WHERE platform = :platform
                      AND group_id = :group_id
                      AND status = 'valid'
                    ORDER BY last_publish_at ASC NULLS FIRST
                """),
                {"platform": platform, "group_id": group_id},
            )
            return [
                {
                    "id": row[0],
                    "account_name": row[1],
                    # A3：读取时解密（历史明文原样返回，由写回路径自愈迁移）
                    "cookie_json": decrypt_cookie_json_or_passthrough(row[2])[0],
                    "last_publish_at": row[3],
                }
                for row in result.fetchall()
            ]

    async def update_publish_time(self, platform: str, account: str) -> None:
        """更新最后发布时间（发布成功后调用，用于轮换排序）。"""
        async with get_session() as session:
            await session.execute(
                text("""
                    UPDATE cookies
                    SET last_publish_at = :now, updated_at = :now
                    WHERE platform = :platform AND account_name = :account
                """),
                {
                    "now": datetime.now(timezone.utc),
                    "platform": platform,
                    "account": account,
                },
            )

    async def _call_platform_check(
        self,
        platform: str,
        account: str,
        cookie_json: str,
    ) -> bool:
        """调用平台特定的 Cookie 有效性检测。

        TODO: 各平台实现参考 social-auto-upload 的 check 函数
        - douyin: 访问 https://creator.douyin.com/ 检查登录态
        - xhs: 访问 https://www.xiaohongshu.com/ 检查登录态
        - bilibili: 访问 https://member.bilibili.com/ 检查登录态
        - 等等
        """
        try:
            # 临时实现：仅检查 cookie_json 是否非空且能解析
            if not cookie_json:
                return False
            cookies = json.loads(cookie_json)
            return len(cookies) > 0
        except Exception:
            return False

    async def _call_platform_login(self, platform: str, account: str) -> str | None:
        """调用平台特定的登录接口生成二维码。

        TODO: 各平台实现参考 social-auto-upload 的 login 函数
        """
        # 临时实现：返回 None（需运营手动登录）
        logger.warning(f"平台 {platform} 登录功能待实现，请运营手动登录账号 {account}")
        return None


# 全局单例
_cookie_pool: CookiePool | None = None


def get_cookie_pool() -> CookiePool:
    """获取 Cookie 池单例。"""
    global _cookie_pool
    if _cookie_pool is None:
        _cookie_pool = CookiePool()
    return _cookie_pool
