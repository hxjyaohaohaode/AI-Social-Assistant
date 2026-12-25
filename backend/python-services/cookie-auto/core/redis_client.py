"""Redis 客户端（与主项目共享）。

设计要点：
- 与主项目共享 Redis（BullMQ 队列复用）
- key 命名规范：cookie-auto:{type}:{id}（多数据结构混合）
- 提供 String / Hash / Stream / Sorted Set 多种数据结构封装
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Optional

import redis.asyncio as aioredis

from .config import STATIC_CONFIG
from .logger import logger


# 全局 Redis 连接
_redis: aioredis.Redis | None = None


# ============================================================================
# Key 命名规范
# ============================================================================

class RedisKeys:
    """Redis key 命名规范（多数据结构混合）。"""

    # String 类型：单值缓存
    COOKIE_CACHE = "cookie-auto:cookie:cache:{platform}:{account}"  # Cookie JSON 缓存
    TASK_LOCK = "cookie-auto:lock:task:{task_id}"  # 任务锁
    CONFIG_CACHE = "cookie-auto:config:cache:{key}"  # 配置缓存

    # Hash 类型：对象存储
    COOKIE_POOL = "cookie-auto:cookies:pool"  # field=account_id, value=cookie_json
    TASK_STATUS = "cookie-auto:task:status"  # field=task_id, value=status_json
    PLATFORM_HEALTH = "cookie-auto:health:platform"  # field=platform, value=health_json

    # Stream 类型：事件流
    WEBHOOK_EVENTS = "cookie-auto:events:webhook"  # Webhook 事件流
    CALIBRATION_QUEUE = "cookie-auto:events:calibration"  # 校准任务流

    # Sorted Set 类型：优先级队列
    PUBLISH_QUEUE = "cookie-auto:queue:publish"  # score=priority, member=task_id
    CRAWL_QUEUE = "cookie-auto:queue:crawl"  # score=priority, member=task_id
    ALERT_QUEUE = "cookie-auto:queue:alert"  # score=timestamp, member=alert_id

    # 消费者组
    WEBHOOK_GROUP = "cookie-auto:webhook-consumers"
    CALIBRATION_GROUP = "cookie-auto:calibration-consumers"


# 释放锁的 Lua 脚本（B4：value 比对式原子释放，防误删他人锁）
_RELEASE_LOCK_LUA = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
else
    return 0
end
"""

# 续租锁的 Lua 脚本（B1：仅持有人可续租，重置 TTL）
_RENEW_LOCK_LUA = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
else
    return 0
end
"""


async def get_redis() -> aioredis.Redis:
    """获取 Redis 客户端。"""
    global _redis
    if _redis is None:
        _redis = aioredis.from_url(
            STATIC_CONFIG.redis_url,
            encoding="utf-8",
            decode_responses=True,
            max_connections=20,
        )
        logger.info("Redis 客户端已初始化")
    return _redis


async def close_redis() -> None:
    """关闭 Redis 连接。"""
    global _redis
    if _redis is not None:
        await _redis.close()
        _redis = None
        logger.info("Redis 连接已关闭")


async def check_redis_health() -> bool:
    """Redis 健康检查。"""
    if _redis is None:
        return False
    try:
        return await _redis.ping()
    except Exception as e:
        logger.error(f"Redis 健康检查失败: {e}")
        return False


# ============================================================================
# 便捷操作封装
# ============================================================================

async def set_cookie_cache(platform: str, account: str, cookie_json: str, ttl: int = 300) -> None:
    """缓存 Cookie JSON（5 分钟 TTL，与 Cookie 实时检测频率对齐）。"""
    redis = await get_redis()
    await redis.setex(RedisKeys.COOKIE_CACHE.format(platform=platform, account=account), ttl, cookie_json)


async def get_cookie_cache(platform: str, account: str) -> str | None:
    """获取 Cookie JSON 缓存。"""
    redis = await get_redis()
    return await redis.get(RedisKeys.COOKIE_CACHE.format(platform=platform, account=account))


async def invalidate_cookie_cache(platform: str, account: str) -> None:
    """失效 Cookie 缓存（Cookie 失效时调用）。"""
    redis = await get_redis()
    await redis.delete(RedisKeys.COOKIE_CACHE.format(platform=platform, account=account))


async def acquire_task_lock(task_id: str, ttl: int = 1800) -> str | None:
    """获取任务锁（默认 30 分钟自动释放）。

    B4：锁值使用随机 uuid（owner token），释放时做 value 比对式原子释放，
    防止超时后误删其他持有者的锁。

    Args:
        task_id: 任务 ID
        ttl: 锁 TTL（秒），默认 30 分钟

    Returns:
        成功返回 owner token（uuid 字符串，用于 release/renew），失败返回 None。
        返回值真值语义与历史 bool 版本兼容（None 为假，token 为真）。
    """
    redis = await get_redis()
    owner_token = str(uuid.uuid4())
    acquired = await redis.set(
        RedisKeys.TASK_LOCK.format(task_id=task_id),
        owner_token,
        nx=True,  # 仅当 key 不存在时设置
        ex=ttl,
    )
    return owner_token if acquired else None


async def renew_task_lock(task_id: str, owner_token: str, ttl: int = 1800) -> bool:
    """续租任务锁（B1：重试等待期间重置 TTL，防止长任务被自动过期）。

    仅当当前持有人与 owner_token 一致时才续租（Lua 原子操作）。

    Returns:
        True=续租成功；False=锁不存在或已被他人持有
    """
    redis = await get_redis()
    result = await redis.eval(
        _RENEW_LOCK_LUA,
        1,
        RedisKeys.TASK_LOCK.format(task_id=task_id),
        owner_token,
        str(int(ttl)),
    )
    return int(result) == 1


async def release_task_lock(task_id: str, owner_token: str | None = None) -> None:
    """释放任务锁。

    B4：传入 owner_token 时执行 value 比对式 Lua 原子释放
    （只有锁的持有者能删除）；未传时退化为直接删除（兼容旧调用方）。

    Args:
        task_id: 任务 ID
        owner_token: acquire_task_lock 返回的持有者凭证（推荐传入）
    """
    redis = await get_redis()
    lock_key = RedisKeys.TASK_LOCK.format(task_id=task_id)
    if owner_token:
        await redis.eval(_RELEASE_LOCK_LUA, 1, lock_key, owner_token)
    else:
        await redis.delete(lock_key)


async def publish_webhook_event(event_type: str, data: dict[str, Any]) -> str:
    """发布 Webhook 事件到 Stream（消费者组模式）。

    B4：xadd 增加 maxlen=10000 approximate=True，防止 Stream 无限增长撑爆内存。

    Args:
        event_type: 事件类型（如 publish-success）
        data: 事件数据

    Returns:
        Stream entry ID
    """
    redis = await get_redis()
    entry = {
        "type": event_type,
        "data": json.dumps(data, ensure_ascii=False, default=str),
        "timestamp": str(int(__import__("time").time())),
    }
    return await redis.xadd(
        RedisKeys.WEBHOOK_EVENTS,
        entry,
        maxlen=10000,
        approximate=True,
    )


async def enqueue_publish_task(task_id: str, priority: int = 5) -> None:
    """将发布任务加入优先级队列。

    Args:
        task_id: 任务 ID
        priority: 优先级（数字越小优先级越高，1=最高，10=最低）
    """
    redis = await get_redis()
    await redis.zadd(RedisKeys.PUBLISH_QUEUE, {task_id: priority})


async def dequeue_publish_task() -> str | None:
    """从优先级队列取出发布任务（阻塞式，最多阻塞 30 秒）。

    B4：修复 bzpopmin 返回三元组 (key, member, score) 的解包 bug。
    """
    redis = await get_redis()
    result = await redis.bzpopmin(RedisKeys.PUBLISH_QUEUE, timeout=30)
    if not result:
        return None
    # bzpopmin 返回 [key, member, score] 三元组
    _key, task_id, _score = result
    return task_id
