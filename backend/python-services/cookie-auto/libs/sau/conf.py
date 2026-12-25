"""social-auto-upload 运行时配置（替代原项目的 conf.py）。

设计要点：
- 原项目通过 `from conf import BASE_DIR, DEBUG_MODE, ...` 引用配置
- 这里提供同名变量，让 vendor 进来的 uploader 模块无需修改即可运行
- 配置从环境变量读取，与 cookie-auto 子系统的 core/config.py 对齐
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

# 基础目录（sau 包根目录）
BASE_DIR: Path = Path(__file__).parent.resolve()

# 调试模式
DEBUG_MODE: bool = os.getenv("SAU_DEBUG_MODE", "false").lower() in ("1", "true", "yes")

# Chromium 配置
LOCAL_CHROME_HEADLESS: bool = os.getenv("CHROMIUM_HEADLESS", "true").lower() in ("1", "true", "yes")
LOCAL_CHROME_PATH: str = os.getenv("CHROMIUM_PATH", "")

# 小红书签名服务地址（可选，若未配置则使用本地签名）
XHS_SERVER: str = os.getenv("XHS_SIGN_SERVER", "")

# 临时目录（用于存放 cookie 文件、二维码图片等）
TEMP_DIR: Path = Path(os.getenv("SAU_TEMP_DIR", tempfile.gettempdir())) / "sau_cookie_auto"
TEMP_DIR.mkdir(parents=True, exist_ok=True)

# cookies 目录
COOKIES_DIR: Path = BASE_DIR / "cookies"
COOKIES_DIR.mkdir(parents=True, exist_ok=True)
