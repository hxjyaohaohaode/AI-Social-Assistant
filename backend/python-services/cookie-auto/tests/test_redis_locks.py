"""B4：Redis 锁与队列封装行为测试（F1，使用内存 FakeRedis 模拟）。

覆盖点：
  1. acquire_task_lock 返回 owner token（uuid），重复获取失败
  2. release_task_lock：value 比对式 Lua 原子释放 —— 非持有人不能删锁
  3. renew_task_lock：仅持有人可续租
  4. dequeue_publish_task：bzpopmin 三元组 [key, member, score] 正确解包
  5. publish_webhook_event：xadd 携带 maxlen/approximate 参数

信息时效：截至 2026-08-22
"""

from __future__ import annotations

import sys
import types
from pathlib import Path

import pytest

# 与 tests/test_workers_contract.py 相同的命名空间包注册模式
_ROOT = Path(__file__).resolve().parent.parent
if "cookie_auto" not in sys.modules:
    _pkg = types.ModuleType("cookie_auto")
    _pkg.__path__ = [str(_ROOT)]  # type: ignore[attr-defined]
    sys.modules["cookie_auto"] = _pkg

from cookie_auto.core import redis_client as rc  # noqa: E402


class FakeRedis:
    """最小 Redis 语义模拟（SET NX EX / GET / Lua 比对删除与续租 / zset / stream）。"""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.sorted_sets: dict[str, dict[str, float]] = {}
        self.streams: list[tuple[str, dict, int | None, bool | None]] = []

    async def set(self, key: str, value: str, nx: bool = False, ex: int | None = None):
        if nx and key in self.store:
            return None
        self.store[key] = value
        return True

    async def get(self, key: str):
        return self.store.get(key)

    async def delete(self, *keys: str) -> int:
        removed = 0
        for key in keys:
            if key in self.store:
                del self.store[key]
                removed += 1
        return removed

    async def eval(self, script: str, numkeys: int, key: str, *args):
        if "DEL" in script:  # 释放锁脚本：value 比对后 DEL
            token = args[0]
            if self.store.get(key) == token:
                del self.store[key]
                return 1
            return 0
        # 续租脚本：value 比对后重置 TTL（此处仅验证比对语义）
        token, ttl = args[0], args[1]
        if self.store.get(key) == token:
            return 1
        return 0

    async def bzpopmin(self, key: str, timeout: int = 0):
        members = self.sorted_sets.get(key)
        if not members:
            return None
        member, score = min(members.items(), key=lambda kv: kv[1])
        del members[member]
        # 真实 redis-py 返回三元组 [key, member, score]
        return [key, member, score]

    async def zadd(self, key: str, mapping: dict[str, float]) -> int:
        self.sorted_sets.setdefault(key, {}).update(mapping)
        return len(mapping)

    async def xadd(self, key: str, entry: dict, maxlen: int | None = None,
                   approximate: bool | None = None) -> str:
        self.streams.append((key, entry, maxlen, approximate))
        return f"{len(self.streams)}-0"


@pytest.fixture()
def fake_redis(monkeypatch) -> FakeRedis:
    fake = FakeRedis()

    async def _get_redis():
        return fake

    monkeypatch.setattr(rc, "get_redis", _get_redis)
    return fake


@pytest.mark.asyncio
async def test_acquire_returns_owner_token_and_blocks_second(fake_redis) -> None:
    token = await rc.acquire_task_lock("t-1", ttl=60)
    assert isinstance(token, str) and len(token) >= 32  # uuid
    assert fake_redis.store[rc.RedisKeys.TASK_LOCK.format(task_id="t-1")] == token

    second = await rc.acquire_task_lock("t-1", ttl=60)
    assert second is None


@pytest.mark.asyncio
async def test_release_with_wrong_owner_keeps_lock(fake_redis) -> None:
    owner = await rc.acquire_task_lock("t-2", ttl=60)
    impostor = "not-the-owner"

    await rc.release_task_lock("t-2", impostor)
    # 锁仍在（防误删他人锁）
    assert rc.RedisKeys.TASK_LOCK.format(task_id="t-2") in fake_redis.store

    await rc.release_task_lock("t-2", owner)
    assert rc.RedisKeys.TASK_LOCK.format(task_id="t-2") not in fake_redis.store


@pytest.mark.asyncio
async def test_renew_only_by_owner(fake_redis) -> None:
    owner = await rc.acquire_task_lock("t-3", ttl=60)
    assert await rc.renew_task_lock("t-3", "wrong-token") is False
    assert await rc.renew_task_lock("t-3", owner) is True


@pytest.mark.asyncio
async def test_dequeue_unwraps_bzpopmin_triple(fake_redis, monkeypatch) -> None:
    """修复回归：bzpopmin 返回 [key, member, score] 三元组，解包不得错位。"""
    await rc.enqueue_publish_task("task-low", priority=9)
    await rc.enqueue_publish_task("task-high", priority=1)

    first = await rc.dequeue_publish_task()
    assert first == "task-high"  # 分数越小越先出队
    second = await rc.dequeue_publish_task()
    assert second == "task-low"
    assert await rc.dequeue_publish_task() is None


@pytest.mark.asyncio
async def test_publish_webhook_event_caps_stream_length(fake_redis) -> None:
    await rc.publish_webhook_event("publish_success", {"ok": True})
    key, entry, maxlen, approximate = fake_redis.streams[-1]
    assert maxlen == 10000
    assert approximate is True
    assert entry["type"] == "publish_success"
