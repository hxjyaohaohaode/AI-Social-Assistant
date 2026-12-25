"""pytest 共享配置。

将 cookie-auto 包根目录加入 sys.path,使 `from model.xxx import ...` 可直接导入。

信息时效: 截至 2026-07-30
"""

from __future__ import annotations

import sys
from pathlib import Path

# cookie-auto 包根目录( tests/ 的父目录 )
_PKG_ROOT = str(Path(__file__).resolve().parent.parent)
if _PKG_ROOT not in sys.path:
    sys.path.insert(0, _PKG_ROOT)
