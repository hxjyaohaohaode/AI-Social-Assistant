"""C5：calibrate 重试间隔索引 bug 回归测试（F1）。

原实现恒取 retry_intervals[0]，修复后按 retry_count 索引、越界取最后一个。
"""

from __future__ import annotations

import sys
import types
from pathlib import Path

# 与 tests/test_workers_contract.py 相同的命名空间包注册模式
_ROOT = Path(__file__).resolve().parent.parent
if "cookie_auto" not in sys.modules:
    _pkg = types.ModuleType("cookie_auto")
    _pkg.__path__ = [str(_ROOT)]  # type: ignore[attr-defined]
    sys.modules["cookie_auto"] = _pkg

from cookie_auto.workers.calibrate_worker import pick_retry_interval  # noqa: E402


def test_first_retry_uses_first_interval() -> None:
    assert pick_retry_interval(0, [5, 15, 30]) == 5


def test_second_and_third_retry_index_correctly() -> None:
    assert pick_retry_interval(1, [5, 15, 30]) == 15
    assert pick_retry_interval(2, [5, 15, 30]) == 30


def test_out_of_range_takes_last() -> None:
    assert pick_retry_interval(3, [5, 15, 30]) == 30
    assert pick_retry_interval(10, [5, 15, 30]) == 30


def test_negative_count_clamps_to_zero() -> None:
    assert pick_retry_interval(-1, [5, 15, 30]) == 5


def test_empty_intervals_returns_zero() -> None:
    assert pick_retry_interval(0, []) == 0
