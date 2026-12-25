"""数据校准 Worker（核心场景）。

设计要点：
- 高频校准：发布后 24h 内每小时一次
- 双份数据：OAuth 数据与 Cookie 数据都写入 cookie_data_snapshots 表
- 差异告警：差异 > 20% 触发告警
- 失败处理：保留旧数据+重试
- 平台级并发：同平台串行，不同平台并发（最多 8 个）
"""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import text

from ..core.config import get_dynamic_config
from ..core.db import get_session
from ..core.logger import audit_log, logger
from ..core.redis_client import acquire_task_lock, release_task_lock
from ..uploaders.cookie_pool import get_cookie_pool


def pick_retry_interval(retry_count: int, retry_intervals: list[int]) -> int:
    """按重试次数索引取退避间隔（C5）。

    修复原实现恒取 retry_intervals[0] 的 bug：
        - retry_count=0 → intervals[0]
        - 越界（retry_count >= len(intervals)）→ 取最后一个
    """
    if not retry_intervals:
        return 0
    idx = max(0, min(retry_count, len(retry_intervals) - 1))
    return retry_intervals[idx]


class CalibrateWorker:
    """数据校准 Worker。

    工作流程：
    1. 从 cookie_publish_records 查询需要校准的发布记录（发布后 24h 内每小时一次）
    2. 调用 Cookie 采集器拉取真实数据
    3. 与最新 OAuth 快照对比，计算差异
    4. 差异 > 20% 触发告警
    5. 写入 cookie_data_snapshots 表（source=cookie）
    6. 失败时保留旧数据+重试（3 次退避 5/15/30 分钟）
    """

    async def run_calibration_cycle(self) -> int:
        """执行一轮校准（每次调用处理所有需要校准的记录）。

        Returns:
            处理的记录数
        """
        config = await get_dynamic_config()

        # 查询需要校准的发布记录
        records = await self._get_records_to_calibrate(config.calibration_high_frequency_duration_hours)

        if not records:
            logger.debug("无需校准的记录")
            return 0

        logger.info(f"本轮校准任务: {len(records)} 条记录")

        # 平台级并发：同平台串行，不同平台并发
        records_by_platform: dict[str, list[dict]] = {}
        for record in records:
            records_by_platform.setdefault(record["platform"], []).append(record)

        tasks = [
            self._calibrate_platform_records(platform, records_list)
            for platform, records_list in records_by_platform.items()
        ]
        await asyncio.gather(*tasks, return_exceptions=True)

        return len(records)

    async def _get_records_to_calibrate(self, hours: int) -> list[dict[str, Any]]:
        """查询需要校准的发布记录。

        规则：
        - 发布时间在最近 24 小时内
        - 已成功发布（status=success）
        - 最近 1 小时内没有 Cookie 校准记录
        """
        async with get_session() as session:
            result = await session.execute(
                text("""
                    SELECT
                        pr.id, pr.platform, pr.platform_content_id,
                        pr.account_name, pr.cookie_id, pr.published_at
                    FROM cookie_publish_records pr
                    WHERE pr.status = 'success'
                      AND pr.published_at >= :cutoff
                      AND pr.platform_content_id IS NOT NULL
                      AND NOT EXISTS (
                          SELECT 1 FROM cookie_data_snapshots ds
                          WHERE ds.record_id = pr.id
                            AND ds.source = 'cookie'
                            AND ds.snapshot_at >= :recent
                      )
                    ORDER BY pr.published_at DESC
                    LIMIT 50
                """),
                {
                    # 目标列 TIMESTAMP WITHOUT TIME ZONE，asyncpg 拒绝 aware 参数
                    # → 剥离 tzinfo（UTC 语义，与库内存量 naive UTC 一致）
                    "cutoff": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=hours),
                    "recent": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=1),
                },
            )
            return [
                {
                    "id": row[0],
                    "platform": row[1],
                    "platform_content_id": row[2],
                    "account_name": row[3],
                    "cookie_id": row[4],
                    "published_at": row[5],
                }
                for row in result.fetchall()
            ]

    async def _calibrate_platform_records(
        self,
        platform: str,
        records: list[dict[str, Any]],
    ) -> None:
        """校准单个平台的所有记录（串行）。"""
        for record in records:
            try:
                # 获取任务锁（30 分钟）
                lock_acquired = await acquire_task_lock(
                    f"calibrate:{record['id']}",
                    ttl=1800,
                )
                if not lock_acquired:
                    logger.debug(f"校准任务已被锁定: {record['id']}")
                    continue

                try:
                    await self._calibrate_single_record(record)
                finally:
                    await release_task_lock(f"calibrate:{record['id']}")

            except Exception as e:
                logger.error(f"校准记录失败 {record['id']}: {e}")
                await self._handle_calibration_failure(record, e)

    async def _calibrate_single_record(self, record: dict[str, Any]) -> None:
        """校准单个发布记录。

        全生命周期流程：
        1. 检测 Cookie 有效性（失效则尝试同平台账号轮换）
        2. 通过 CrawlerRegistry 调用平台爬取器拉真实数据
        3. P2-2 兜底：若 platform_content_id 为空，通过标题反查 ID 后重试
        4. 写入 cookie_data_snapshots 表（source=cookie）
        5. 与最新 OAuth 快照对比，差异>20% 触发告警
        6. 记录审计日志
        """
        platform = record["platform"]
        account = record["account_name"]
        platform_content_id = record["platform_content_id"]

        logger.info(f"开始校准: platform={platform} account={account} content_id={platform_content_id}")

        # 1. 检测 Cookie 有效性
        cookie_pool = get_cookie_pool()
        is_valid = await cookie_pool.check_cookie_realtime(platform, account)
        if not is_valid:
            # 尝试同平台其他账号轮换
            alt_account = await cookie_pool.find_alternative_account(platform, account)
            if not alt_account:
                logger.warning(f"无可用 Cookie: platform={platform} account={account}")
                await self._notify_cookie_invalid(platform, account, record["id"])
                return
            account = alt_account
            logger.info(f"已轮换到账号: {account}")

        # 2. 获取 Cookie 数据
        cookie_data = await self._get_cookie_data(platform, account)
        if not cookie_data:
            logger.warning(f"获取 Cookie 数据失败: {platform}:{account}")
            return

        # 3. 调用平台爬取器拉真实数据（核心：真实调 CrawlerRegistry）
        crawl_data = await self._fetch_real_data_from_platform(
            platform, platform_content_id, account, cookie_data
        )

        # 4. P2-2 兜底：若因 platform_content_id 缺失导致采集失败，尝试标题反查
        if not crawl_data and not platform_content_id:
            logger.info(f"content_id 缺失，尝试标题反查兜底: record={record['id']}")
            crawl_data = await self._fetch_real_data_by_title_fallback(
                platform, account, cookie_data, record
            )

        if not crawl_data:
            logger.warning(f"采集真实数据失败: platform={platform} content_id={platform_content_id}")
            return

        # 5. 写入 cookie_data_snapshots 表（source=cookie）
        await self._write_snapshot(
            record_id=record["id"],
            source="cookie",
            data=crawl_data,
        )

        # 6. 获取最新 OAuth 快照
        oauth_snapshot = await self._get_latest_snapshot(record["id"], "oauth")

        # 7. 计算差异并告警
        if oauth_snapshot:
            await self._check_discrepancy(record, oauth_snapshot, crawl_data)

        # 8. 记录审计日志
        await audit_log(
            action="calibration_completed",
            resource_type="publish_record",
            resource_id=record["id"],
            details={
                "platform": platform,
                "account": account,
                "content_id": platform_content_id,
                "crawl_data": crawl_data,
            },
        )

        logger.info(f"校准完成: {record['id']}")

    async def _fetch_real_data_from_platform(
        self,
        platform: str,
        platform_content_id: str,
        account: str,
        cookie_data: str,
    ) -> dict[str, Any] | None:
        """从平台拉取真实数据（通过 CrawlerRegistry 路由到对应爬取器）。

        真实化改造（P0-1）：
        - 通过 CrawlerRegistry 获取平台爬取器实例
        - 构造 CrawlTask（crawl_type=detail）
        - 调用 crawler.crawl_detail(task, cookie_data) 拿真实数据
        - 将 CrawlResult 转为 cookie_data_snapshots 所需的 dict 格式

        覆盖平台：douyin / xhs / kuaishou / bilibili / weibo / zhihu / tieba
        平台别名处理：xiaohongshu → xhs（CrawlerRegistry 已支持）

        信息时效: 截至 2026-07-28
        """
        if not platform_content_id:
            logger.warning(f"platform_content_id 为空，无法调详情API: platform={platform}")
            return None

        from ..crawlers.base_crawler import CrawlTask
        from ..crawlers.registry import get_crawler_registry

        registry = get_crawler_registry()
        crawler = registry.get_crawler(platform)

        if crawler is None:
            logger.error(f"平台 {platform} 未注册爬取器，无法校准")
            return None

        # 构造采集任务
        task = CrawlTask(
            task_id=f"calibrate_{platform}_{platform_content_id}",
            platform=platform,
            crawl_type="detail",
            platform_note_id=platform_content_id,
            account=account,
            limit=1,
        )

        try:
            result = await crawler.crawl_detail(task, cookie_data)
            if result is None:
                logger.warning(
                    f"爬取器返回空: platform={platform} content_id={platform_content_id}"
                )
                return None

            # 转为 cookie_data_snapshots 所需格式
            crawl_data: dict[str, Any] = {
                "play_count": int(result.play_count or 0),
                "like_count": int(result.like_count or 0),
                "comment_count": int(result.comment_count or 0),
                "share_count": int(result.share_count or 0),
                "collect_count": int(result.collect_count or 0),
                "follower_count": int(result.follower_count or 0),
                "title": result.title,
                "author_name": result.author_name,
                "publish_time": result.publish_time,
                "raw_data": result.raw_json,
            }

            logger.info(
                f"采集真实数据成功: platform={platform} content_id={platform_content_id} "
                f"plays={crawl_data['play_count']} likes={crawl_data['like_count']} "
                f"comments={crawl_data['comment_count']}"
            )
            return crawl_data

        except Exception as exc:
            logger.error(
                f"爬取器调用异常: platform={platform} content_id={platform_content_id}: {exc}",
                exc_info=True,
            )
            return None

    async def _fetch_real_data_by_title_fallback(
        self,
        platform: str,
        account: str,
        cookie_data: str,
        record: dict[str, Any],
    ) -> dict[str, Any] | None:
        """P2-2 兜底：当 platform_content_id 缺失时，通过标题反查 ID。

        场景：上传器上传后未能立即拿到 content_id（如 Playwright 上传后页面跳转延迟），
        此时通过爬取器的 crawl_search 用标题作为关键词搜索，匹配最相似的结果，
        提取其 platform_note_id 后再调 crawl_detail 拿真实数据。

        匹配策略：
        1. 从 cookie_publish_records 拿 title
        2. 用 title 作为关键词调用 crawl_search
        3. 找到 title 完全匹配或包含关系的结果
        4. 用匹配到的 platform_note_id 调 crawl_detail

        信息时效: 截至 2026-07-28
        """
        title = await self._get_record_title(record["id"])
        if not title:
            logger.warning(f"标题反查兜底失败：record={record['id']} 无 title")
            return None

        from ..crawlers.base_crawler import CrawlTask
        from ..crawlers.registry import get_crawler_registry

        registry = get_crawler_registry()
        crawler = registry.get_crawler(platform)
        if crawler is None:
            return None

        # 步骤1：用标题作为关键词搜索
        search_task = CrawlTask(
            task_id=f"calibrate_fallback_{platform}_{record['id']}",
            platform=platform,
            crawl_type="search",
            keyword=title,
            account=account,
            limit=10,
        )

        try:
            search_results = await crawler.crawl_search(search_task, cookie_data)
        except Exception as exc:
            logger.warning(f"标题反查搜索失败: platform={platform} title={title}: {exc}")
            return None

        if not search_results:
            logger.info(f"标题反查无搜索结果: platform={platform} title={title}")
            return None

        # 步骤2：匹配最相似的结果（优先完全匹配，其次包含关系）
        matched_note_id: str | None = None
        title_lower = title.lower().strip()
        for result in search_results:
            result_title = (result.title or "").lower().strip()
            if not result_title:
                continue
            # 优先完全匹配
            if result_title == title_lower:
                matched_note_id = result.platform_note_id
                break
            # 其次包含关系（任一包含对方）
            if title_lower in result_title or result_title in title_lower:
                matched_note_id = result.platform_note_id
                # 不 break，继续找可能有完全匹配的

        if not matched_note_id:
            logger.info(
                f"标题反查未找到匹配项: platform={platform} title={title} "
                f"候选数={len(search_results)}"
            )
            return None

        logger.info(
            f"标题反查匹配成功: platform={platform} title={title} "
            f"matched_note_id={matched_note_id}"
        )

        # 步骤3：用匹配到的 note_id 调 crawl_detail 拿真实数据
        # 同时回填 platform_content_id 到 cookie_publish_records（闭合数据环）
        await self._backfill_content_id(record["id"], matched_note_id)

        return await self._fetch_real_data_from_platform(
            platform, matched_note_id, account, cookie_data
        )

    async def _get_record_title(self, record_id: str) -> str | None:
        """从 cookie_publish_records 查询 title 字段。"""
        async with get_session() as session:
            result = await session.execute(
                text("SELECT title FROM cookie_publish_records WHERE id = :id"),
                {"id": record_id},
            )
            row = result.fetchone()
            return row[0] if row else None

    async def _backfill_content_id(
        self, record_id: str, platform_content_id: str
    ) -> None:
        """回填 platform_content_id 到 cookie_publish_records（闭合数据环）。"""
        async with get_session() as session:
            await session.execute(
                text("""
                    UPDATE cookie_publish_records
                    SET platform_content_id = :content_id,
                        updated_at = :now
                    WHERE id = :record_id
                      AND (platform_content_id IS NULL OR platform_content_id = '')
                """),
                {
                    "content_id": platform_content_id,
                    "record_id": record_id,
                    "now": datetime.now(timezone.utc),
                },
            )
        logger.info(
            f"回填 platform_content_id: record={record_id} content_id={platform_content_id}"
        )

    async def _write_snapshot(
        self,
        record_id: str,
        source: str,
        data: dict[str, Any],
    ) -> str:
        """写入数据快照。"""
        snapshot_id = str(uuid.uuid4())
        async with get_session() as session:
            await session.execute(
                text("""
                    INSERT INTO cookie_data_snapshots
                    (id, record_id, source, snapshot_at,
                     play_count, like_count, comment_count, share_count, collect_count,
                     follower_count, new_follower_count_24h, following_count,
                     completion_rate, engagement_rate, avg_watch_duration,
                     raw_data, created_at)
                    VALUES
                    (:id, :record_id, :source, :snapshot_at,
                     :play_count, :like_count, :comment_count, :share_count, :collect_count,
                     :follower_count, :new_follower_count_24h, :following_count,
                     :completion_rate, :engagement_rate, :avg_watch_duration,
                     :raw_data, :created_at)
                """),
                {
                    "id": snapshot_id,
                    "record_id": record_id,
                    "source": source,
                    "snapshot_at": datetime.now(timezone.utc),
                    "play_count": data.get("play_count", 0),
                    "like_count": data.get("like_count", 0),
                    "comment_count": data.get("comment_count", 0),
                    "share_count": data.get("share_count", 0),
                    "collect_count": data.get("collect_count", 0),
                    "follower_count": data.get("follower_count", 0),
                    "new_follower_count_24h": data.get("new_follower_count_24h", 0),
                    "following_count": data.get("following_count", 0),
                    "completion_rate": data.get("completion_rate", 0.0),
                    "engagement_rate": data.get("engagement_rate", 0.0),
                    "avg_watch_duration": data.get("avg_watch_duration", 0.0),
                    # C6：dict 参数统一先 json.dumps（与 pg_store 口径一致）
                    "raw_data": json.dumps(data, ensure_ascii=False, default=str),
                    "created_at": datetime.now(timezone.utc),
                },
            )
        return snapshot_id

    async def _get_latest_snapshot(
        self,
        record_id: str,
        source: str,
    ) -> dict[str, Any] | None:
        """获取指定来源的最新快照。"""
        async with get_session() as session:
            result = await session.execute(
                text("""
                    SELECT play_count, like_count, comment_count, share_count, collect_count,
                           follower_count, snapshot_at
                    FROM cookie_data_snapshots
                    WHERE record_id = :record_id AND source = :source
                    ORDER BY snapshot_at DESC
                    LIMIT 1
                """),
                {"record_id": record_id, "source": source},
            )
            row = result.fetchone()
            if not row:
                return None
            return {
                "play_count": row[0],
                "like_count": row[1],
                "comment_count": row[2],
                "share_count": row[3],
                "collect_count": row[4],
                "follower_count": row[5],
                "snapshot_at": row[6],
            }

    async def _check_discrepancy(
        self,
        record: dict[str, Any],
        oauth_data: dict[str, Any],
        cookie_data: dict[str, Any],
    ) -> None:
        """检查数据差异并触发告警。"""
        config = await get_dynamic_config()
        threshold = config.data_discrepancy_threshold  # 默认 0.20

        # 计算各字段差异
        fields_to_check = ["play_count", "like_count", "comment_count", "share_count", "collect_count"]
        discrepancies = []

        for field in fields_to_check:
            oauth_val = oauth_data.get(field, 0) or 0
            cookie_val = cookie_data.get(field, 0) or 0

            if oauth_val == 0 and cookie_val == 0:
                continue

            # 差异率 = |oauth - cookie| / max(oauth, cookie)
            max_val = max(oauth_val, cookie_val)
            if max_val > 0:
                diff_ratio = abs(oauth_val - cookie_val) / max_val
                if diff_ratio > threshold:
                    discrepancies.append({
                        "field": field,
                        "oauth_value": oauth_val,
                        "cookie_value": cookie_val,
                        "diff_ratio": diff_ratio,
                    })

        if discrepancies:
            await self._trigger_discrepancy_alert(record, discrepancies)

    async def _trigger_discrepancy_alert(
        self,
        record: dict[str, Any],
        discrepancies: list[dict[str, Any]],
    ) -> None:
        """触发数据差异告警。

        FIX-1：事件名统一为下划线 calibration_divergent。
        FIX-4：表名统一为 cookie_ 前缀。
        """
        from ..core.redis_client import publish_webhook_event

        alert_id = str(uuid.uuid4())
        alert_data = {
            "alert_id": alert_id,
            "type": "data-discrepancy",
            "severity": "warning",
            "platform": record["platform"],
            "record_id": record["id"],
            "content_id": record["platform_content_id"],
            "discrepancies": discrepancies,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

        # 写入 cookie_alerts 表（FIX-4：表名统一）
        async with get_session() as session:
            await session.execute(
                text("""
                    INSERT INTO cookie_alerts
                    (id, type, severity, platform, ref_id, title, content, status, created_at)
                    VALUES
                    (:id, :type, :severity, :platform, :ref_id, :title, :content, 'pending', :created_at)
                """),
                {
                    "id": alert_id,
                    "type": "data-discrepancy",
                    "severity": "warning",
                    "platform": record["platform"],
                    "ref_id": record["id"],
                    "title": f"数据差异告警: {record['platform']} 内容 {record['platform_content_id']}",
                    "content": str(discrepancies),
                    "created_at": datetime.now(timezone.utc),
                },
            )

        # Webhook 通知主项目（FIX-1：事件名统一为下划线）
        await publish_webhook_event("calibration_divergent", alert_data)

        logger.warning(f"数据差异告警: record={record['id']} discrepancies={discrepancies}")

    async def _handle_calibration_failure(self, record: dict[str, Any], error: Exception) -> None:
        """处理校准失败（保留旧数据 + 3 次退避重试 5/15/30 分钟）。

        真实化改造（P0-4）：
        - 不阻断主流程，将失败记录写入 calibration_failures 表
        - 通过延迟队列触发退避重试（5/15/30 分钟）
        - 重试3次仍失败则告警，但保留最近一次成功的快照数据

        设计意图：
        - 校准是后台任务，失败不应影响业务主链路
        - 保留旧数据确保前端展示有数据，不出现"数据黑洞"
        - 退避重试避免短时网络抖动导致的虚假失败

        信息时效: 截至 2026-07-28
        """
        failure_id = str(uuid.uuid4())
        retry_intervals = [5, 15, 30]  # 分钟

        # C5：先读当前已重试次数，按索引取退避间隔（越界取最后一个），
        # 修复原实现无论第几次重试都恒取 retry_intervals[0] 的 bug
        async with get_session() as session:
            row = (
                await session.execute(
                    text(
                        "SELECT retry_count FROM cookie_calibration_failures "
                        "WHERE record_id = :record_id"
                    ),
                    {"record_id": record["id"]},
                )
            ).fetchone()
        current_retry_count = int(row[0]) if row and row[0] is not None else 0
        next_retry_minutes = pick_retry_interval(current_retry_count, retry_intervals)
        next_retry_at = datetime.now(timezone.utc) + timedelta(minutes=next_retry_minutes)

        # 1. 写入校准失败记录（便于后续审计与重试调度）
        # FIX-4：表名统一为 cookie_ 前缀
        async with get_session() as session:
            await session.execute(
                text("""
                    INSERT INTO cookie_calibration_failures
                    (id, record_id, platform, error_message, retry_count,
                     next_retry_at, status, created_at)
                    VALUES
                    (:id, :record_id, :platform, :error, 0,
                     :next_retry_at, 'pending', :created_at)
                    ON CONFLICT (record_id) DO UPDATE
                    SET retry_count = cookie_calibration_failures.retry_count + 1,
                        error_message = EXCLUDED.error_message,
                        next_retry_at = EXCLUDED.next_retry_at,
                        status = 'pending',
                        updated_at = :created_at
                """),
                {
                    "id": failure_id,
                    "record_id": record["id"],
                    "platform": record["platform"],
                    "error": str(error)[:500],
                    "next_retry_at": next_retry_at,
                    "created_at": datetime.now(timezone.utc),
                },
            )

        # 2. 发布校准失败告警事件（不阻断，仅通知）
        # FIX-1：事件名统一为下划线 calibration_both_failed
        from ..core.redis_client import publish_webhook_event

        await publish_webhook_event(
            "calibration_both_failed",
            {
                "failure_id": failure_id,
                "record_id": record["id"],
                "platform": record["platform"],
                "content_id": record.get("platform_content_id"),
                "error": str(error)[:500],
                "retry_attempt": current_retry_count + 1,
                "next_retry_minutes": next_retry_minutes,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

        logger.warning(
            f"校准失败已记录: record={record['id']} platform={record['platform']} "
            f"error={error} attempt={current_retry_count + 1} "
            f"next_retry_in={next_retry_minutes}min"
        )

    async def _notify_cookie_invalid(
        self,
        platform: str,
        account: str,
        record_id: str,
    ) -> None:
        """通知 Cookie 失效。

        FIX-1：事件名统一为下划线 cookie_check_invalid。
        """
        from ..core.redis_client import publish_webhook_event

        await publish_webhook_event(
            "cookie_check_invalid",
            {
                "platform": platform,
                "account": account,
                "record_id": record_id,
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
_calibrate_worker: CalibrateWorker | None = None


def get_calibrate_worker() -> CalibrateWorker:
    """获取校准 Worker 单例。"""
    global _calibrate_worker
    if _calibrate_worker is None:
        _calibrate_worker = CalibrateWorker()
    return _calibrate_worker
