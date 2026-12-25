"""B3：bilibili 上传器注册修复回归测试。

背景：uploaders/bilibili_uploader.py 曾 `from uploader.bilibili_uploader.runtime
import BilibiliVideo`，而 runtime 未导出该符号，ImportError 被 registry 吞掉，
导致 bilibili 平台静默不可用。runtime 现已提供 BilibiliVideo 兼容类。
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


def test_runtime_exports_bilibili_video() -> None:
    """以 uploaders/bilibili_uploader.py 的同款导入路径验证符号存在。"""
    # libs/sau 包导入时会注入 sys.path（uploader.* 平铺命名空间）
    import cookie_auto.libs.sau  # noqa: F401

    from uploader.bilibili_uploader.runtime import BilibiliVideo  # noqa: F401


def test_bilibili_video_compat_contract() -> None:
    """兼容类接受上层 _build_sau_uploader_kwargs 的全部参数并提供 main() 入口。"""
    from datetime import datetime

    import cookie_auto.libs.sau  # noqa: F401

    from uploader.bilibili_uploader.runtime import BilibiliVideo

    video = BilibiliVideo(
        title="标题",
        video_path="/tmp/v.mp4",
        tags=["a", "b"],
        publish_date=datetime(2026, 8, 22, 10, 0),
        account_file="/tmp/acc.json",
        description="描述",
        tid=160,
        cover_path="/tmp/cover.jpg",
        unknown_extra="ignored",  # 未知参数不炸
    )
    assert video.title == "标题"
    assert video.tags == ["a", "b"]
    assert video.tid == 160
    assert callable(getattr(video, "main"))  # sau 统一入口约定
    assert callable(getattr(video, "upload_sync"))


def test_fixed_version_tag_not_latest() -> None:
    """B3：默认版本必须是固定 tag 常量（禁止漂移到 latest）。"""
    import cookie_auto.libs.sau  # noqa: F401

    from uploader.bilibili_uploader import runtime

    assert runtime.BILIUP_VERSION != "latest"
    assert runtime.BILIUP_VERSION.startswith("v")


@pytest.mark.asyncio
async def test_registry_registers_bilibili() -> None:
    """registry 注册不再被 ImportError 吞掉：bilibili 必须出现在平台列表。"""
    from cookie_auto.uploaders.registry import get_uploader_registry

    platforms = get_uploader_registry().list_supported_platforms()
    assert "bilibili" in platforms

    # 懒加载实例化不再失败（此前实例化路径因导入错误返回 None）
    uploader = get_uploader_registry().get_uploader("bilibili")
    assert uploader is not None
    assert uploader.platform == "bilibili"

    # 上传器类可解析为 BilibiliVideo 兼容类
    cls = await uploader._get_sau_uploader_class()
    assert cls.__name__ == "BilibiliVideo"
