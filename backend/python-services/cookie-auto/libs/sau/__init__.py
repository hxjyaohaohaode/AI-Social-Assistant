"""social-auto-upload vendor 包。

来源: https://github.com/douyin/social-auto-upload (MIT License)
vendor 时间: 2026-07
修改说明:
- 适配为 cookie-auto 子系统的依赖库
- 不修改原始 uploader 逻辑，仅通过 conf.py 提供运行时配置
- 通过 uploaders/_sau_adapter.py 适配到 BaseUploader 接口
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

# 把 sau 包目录加入 sys.path，让 sau 内部的 `from conf import ...` 能找到 sau/conf.py
_SAU_DIR = Path(__file__).parent.resolve()
if str(_SAU_DIR) not in sys.path:
    sys.path.insert(0, str(_SAU_DIR))

# 把 sau 的父目录也加入，让 `from uploader.xxx` 能找到 sau/uploader
_PARENT_DIR = _SAU_DIR.parent
if str(_PARENT_DIR) not in sys.path:
    sys.path.insert(0, str(_PARENT_DIR))


def get_sau_root() -> Path:
    """返回 sau 包根目录。"""
    return _SAU_DIR


def ensure_cookies_dir(platform: str) -> Path:
    """确保 cookies 目录存在并返回路径。"""
    cookies_dir = _SAU_DIR / "cookies" / platform
    cookies_dir.mkdir(parents=True, exist_ok=True)
    return cookies_dir
