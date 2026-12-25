"""A1/A2 安全修复测试：启动鉴权 fail-closed + 文件名穿越防护（F1）。

覆盖点：
  1. require_internal_token：令牌缺失 / <32 字节 → RuntimeError 拒绝启动
  2. validate_safe_name：../../x 等穿越/注入输入被拒
  3. ensure_path_within：resolve 后逃逸出目标目录被拒
  4. SauAdapterBase._write_cookie_to_file：穿越账号名在写入前被拦截

信息时效：截至 2026-08-22
"""

from __future__ import annotations

import sys
import types
from pathlib import Path
from types import SimpleNamespace

import pytest

# 与 tests/test_workers_contract.py 相同的命名空间包注册模式
_ROOT = Path(__file__).resolve().parent.parent
if "cookie_auto" not in sys.modules:
    _pkg = types.ModuleType("cookie_auto")
    _pkg.__path__ = [str(_ROOT)]  # type: ignore[attr-defined]
    sys.modules["cookie_auto"] = _pkg

from cookie_auto.api.main import require_internal_token  # noqa: E402
from cookie_auto.tools.utils import ensure_path_within, validate_safe_name  # noqa: E402


# ============================================================================
# A1：启动鉴权 fail-closed
# ============================================================================

def test_missing_token_rejects_startup(monkeypatch) -> None:
    """无 token 启动拒绝：缺失或过短都必须抛 RuntimeError。"""
    for bad_token in ("", "short", "a" * 31):
        monkeypatch.setattr(
            sys.modules["cookie_auto.api.main"],
            "STATIC_CONFIG",
            SimpleNamespace(main_project_internal_token=bad_token),
            raising=True,
        )
        with pytest.raises(RuntimeError) as excinfo:
            require_internal_token()
        msg = str(excinfo.value)
        # 错误信息必须写明变量名与生成方法
        assert "COOKIE_AUTO_INTERNAL_TOKEN" in msg
        assert "MAIN_PROJECT_INTERNAL_TOKEN" in msg
        assert "secrets" in msg


def test_valid_token_passes_startup(monkeypatch) -> None:
    monkeypatch.setattr(
        sys.modules["cookie_auto.api.main"],
        "STATIC_CONFIG",
        SimpleNamespace(main_project_internal_token="a" * 32),
        raising=True,
    )
    require_internal_token()  # 不抛异常即通过


# ============================================================================
# A2：安全文件名校验
# ============================================================================

@pytest.mark.parametrize("bad", [
    "../../etc/passwd",
    "..\\..\\windows\\system32",
    "user/name",
    "user name",
    "小明",           # 非 ASCII
    "",               # 空
    "a" * 65,         # 超长
    "acc;drop table", # 注入特征字符
])
def test_validate_safe_name_rejects_traversal(bad) -> None:
    with pytest.raises(ValueError):
        validate_safe_name(bad, "account")


@pytest.mark.parametrize("good", ["douyin", "xhs", "acc_1", "user-a", "A" * 64])
def test_validate_safe_name_accepts_normal(good) -> None:
    assert validate_safe_name(good, "account") == good


def test_ensure_path_within_blocks_escape(tmp_path) -> None:
    allowed = tmp_path / "cookies"
    allowed.mkdir()
    evil = tmp_path / "evil" / "x.json"
    evil.parent.mkdir()
    with pytest.raises(ValueError, match="路径越界|不在允许目录"):
        ensure_path_within(evil, allowed)


def test_write_cookie_file_rejects_traversal_account(tmp_path) -> None:
    """A2 双保险：platform/account 拼文件名前校验，穿越账号直接 ValueError。"""
    import asyncio

    from cookie_auto.uploaders._sau_adapter import SauAdapterBase

    adapter = object.__new__(SauAdapterBase)
    adapter.platform = "douyin"
    adapter._cookies_dir = tmp_path

    with pytest.raises(ValueError):
        asyncio.run(adapter._write_cookie_to_file("../../evil", "{}"))

    # 合法账号正常写入且落在 cookies 目录内
    written = asyncio.run(adapter._write_cookie_to_file("ok_account-1", '{"a": 1}'))
    assert written.resolve().is_relative_to(tmp_path.resolve())
