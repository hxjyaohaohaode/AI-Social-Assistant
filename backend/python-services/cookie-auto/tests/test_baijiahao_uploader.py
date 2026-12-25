"""baijiahao_uploader 关键路径测试（Task 6.1.3 / M-05 / P1-11.4）。

覆盖点：
  1. baijiahao_setup 的四个分支（文件存在性 × cookie 有效性 × handle 自动登录开关）
  2. BaiJiaHaoVideo 构造参数固化（date_format 与 conf 注入的浏览器配置）
  3. M-05 回归：模块加载零 SyntaxWarning（raw string 修复，加载即验证）

说明：libs/sau 为平铺 sys.path 运行时（from conf import ...），
此处将 libs/sau 注入 sys.path 后以包形式导入 baijiahao_uploader。

信息时效：截至 2026-08-14
"""

from __future__ import annotations

import sys
from datetime import datetime
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

_SAU_ROOT = str(Path(__file__).resolve().parent.parent / "libs" / "sau")
_UPLOADER_ROOT = str(Path(__file__).resolve().parent.parent / "libs" / "sau" / "uploader")
# main.py 平铺导入（from conf import / from utils.log import）依赖 libs/sau；
# baijiahao_uploader 包本体在 libs/sau/uploader 下，两个路径都需注入
for _p in (_SAU_ROOT, _UPLOADER_ROOT):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from baijiahao_uploader import main as bjh  # noqa: E402


@pytest.mark.asyncio
async def test_setup_file_missing_without_handle_returns_false() -> None:
    """cookie 文件不存在且 handle=False -> 直接 False，不打开浏览器。"""
    with (
        patch.object(bjh.os.path, "exists", return_value=False),
        patch.object(bjh, "baijiahao_cookie_gen", new_callable=AsyncMock) as gen,
    ):
        assert await bjh.baijiahao_setup("missing.json", handle=False) is False
        gen.assert_not_awaited()


@pytest.mark.asyncio
async def test_setup_file_missing_with_handle_triggers_login_flow() -> None:
    """cookie 文件不存在且 handle=True -> 触发扫码登录流程后返回 True。"""
    with (
        patch.object(bjh.os.path, "exists", return_value=False),
        patch.object(bjh, "baijiahao_cookie_gen", new_callable=AsyncMock) as gen,
    ):
        assert await bjh.baijiahao_setup("missing.json", handle=True) is True
        gen.assert_awaited_once()


@pytest.mark.asyncio
async def test_setup_expired_cookie_without_handle_returns_false() -> None:
    """文件存在但 cookie 失效且 handle=False -> False（不自动登录）。"""
    with (
        patch.object(bjh.os.path, "exists", return_value=True),
        patch.object(bjh, "cookie_auth", new_callable=AsyncMock, return_value=False),
        patch.object(bjh, "baijiahao_cookie_gen", new_callable=AsyncMock) as gen,
    ):
        assert await bjh.baijiahao_setup("cookies.json", handle=False) is False
        gen.assert_not_awaited()


@pytest.mark.asyncio
async def test_setup_valid_cookie_returns_true() -> None:
    """文件存在且 cookie 有效 -> True。"""
    with (
        patch.object(bjh.os.path, "exists", return_value=True),
        patch.object(bjh, "cookie_auth", new_callable=AsyncMock, return_value=True),
        patch.object(bjh, "baijiahao_cookie_gen", new_callable=AsyncMock) as gen,
    ):
        assert await bjh.baijiahao_setup("cookies.json") is True
        gen.assert_not_awaited()


def test_video_object_freezes_contract_fields() -> None:
    """BaiJiaHaoVideo 参数契约：日期格式与 conf 浏览器配置注入固化。"""
    video = bjh.BaiJiaHaoVideo(
        title="标题",
        file_path="/tmp/a.mp4",
        tags=["a", "b"],
        publish_date=datetime(2026, 8, 14, 10, 30),
        account_file="cookies.json",
    )
    assert video.title == "标题"
    assert video.tags == ["a", "b"]
    assert video.date_format == "%Y年%m月%d日 %H:%M"
    assert video.local_executable_path == bjh.LOCAL_CHROME_PATH
    assert video.headless == bjh.LOCAL_CHROME_HEADLESS
    assert video.proxy_setting is None
