"""B2/C8：Chromium LRU 上限与调度器排水测试。

覆盖点：
  1. ChromiumManager.get_context 超 CHROMIUM_MAX_INSTANCES 上限时 LRU 关闭最旧 context
  2. release_context 释放并关闭
  3. SchedulerService.stop() 排水：等待在途任务（≤10s）后再退出
"""

from __future__ import annotations

import asyncio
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

from cookie_auto.core.chromium import ChromiumManager  # noqa: E402
from cookie_auto.workers.scheduler import SchedulerService  # noqa: E402


class FakeContext:
    def __init__(self, name: str, closed: list[str]) -> None:
        self._name = name
        self._closed = closed

    async def close(self) -> None:
        self._closed.append(self._name)


class FakeBrowser:
    def __init__(self) -> None:
        self.created = 0

    async def new_context(self, **kwargs) -> FakeContext:
        self.created += 1
        return FakeContext(f"ctx-{self.created}", CLOSED)


CLOSED: list[str] = []


@pytest.fixture()
def manager() -> ChromiumManager:
    mgr = ChromiumManager(max_instances=2)
    browser = FakeBrowser()

    async def fake_launch(self) -> None:
        self._browser = browser

    mgr._launch_browser = fake_launch.__get__(mgr)  # type: ignore[method-assign]
    return mgr


@pytest.mark.asyncio
async def test_get_context_evicts_oldest_over_lru_limit(manager) -> None:
    await manager.get_context("a")   # 创建 ctx-1
    ctx_b = await manager.get_context("b")  # 创建 ctx-2（达到上限 2）

    # 再次访问 a 刷新其 LRU 位次 → 最旧者变为 b
    _ = await manager.get_context("a")
    await manager.get_context("c")   # 超限：LRU 驱逐 b

    assert manager.active_contexts_count == 2        # 上限不被突破
    assert set(manager._contexts.keys()) == {"a", "c"}
    assert "b" not in manager._contexts
    assert CLOSED == ["ctx-2"]                       # b 的底层 context 已被关闭


@pytest.mark.asyncio
async def test_release_context_closes_and_removes(manager) -> None:
    await manager.get_context("solo")
    before = len(CLOSED)
    await manager.release_context("solo")
    assert manager.active_contexts_count == 0
    assert len(CLOSED) == before + 1


@pytest.mark.asyncio
async def test_scheduler_stop_drains_pending_tasks() -> None:
    """C8：stop() 等待在途任务收尾，不再 wait=False 裸退。"""
    service = SchedulerService()
    ran = asyncio.Event()

    async def quick_job():
        ran.set()

    await service.start()
    # 直接经由 _run_tracked 模拟一个在途任务
    task = asyncio.create_task(service._run_tracked("unit", quick_job))
    await asyncio.wait_for(task, timeout=5)

    await service.stop()
    assert service._scheduler is None
    assert service._inflight_tasks == set()
    assert ran.is_set()


@pytest.mark.asyncio
async def test_run_tracked_deregisters_on_exception() -> None:
    """在途任务登记在异常时也必须解除（防集合泄漏）。

    NOTE：_run_tracked 按调度语义吞掉业务异常（仅记日志），不向外传播。
    """
    service = SchedulerService()

    async def boom():
        raise RuntimeError("boom")

    await service._run_tracked("unit-boom", boom)  # 不抛出

    assert service._inflight_tasks == set()
