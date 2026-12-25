#!/usr/bin/env python3
"""Compile-check all Python files under cookie-auto.

用法:
    python backend/python-services/scripts/py_check.py

退出码:
    0 - 全部 .py 文件 py_compile 通过
    1 - 至少一个文件 py_compile 失败（错误详情打印到 stderr）

设计要点:
- 仅做语法层编译检查（py_compile），不做导入或类型检查
- 默认遍历 cookie-auto/ 下所有 .py 文件（含子目录），保证覆盖完整
- 同时显式列出 P1-04 守护的三个关键文件，便于回归定位
- 不引入第三方依赖，仅使用标准库
"""

from __future__ import annotations

import py_compile
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "cookie-auto"

# P1-04 关键守护目标（即使将来目录结构调整，这三个仍需显式校验）
KEY_TARGETS = [
    ROOT / "model" / "m_douyin.py",
    ROOT / "model" / "m_xiaohongshu.py",
    ROOT / "__init__.py",
]


def collect_targets() -> list[Path]:
    """收集所有需要校验的 .py 文件。

    KEY_TARGETS 优先列出，随后追加 ROOT 下其余 .py 文件（去重）。
    """
    seen: set[Path] = set()
    targets: list[Path] = []

    for key in KEY_TARGETS:
        if key not in seen:
            seen.add(key)
            targets.append(key)

    if ROOT.exists():
        for path in sorted(ROOT.rglob("*.py")):
            if path not in seen:
                seen.add(path)
                targets.append(path)

    return targets


def main() -> int:
    """执行 py_compile 校验，返回退出码。"""
    targets = collect_targets()
    if not targets:
        print(f"ERROR: no python files found under {ROOT}", file=sys.stderr)
        return 1

    errors: list[str] = []
    for target in targets:
        try:
            py_compile.compile(str(target), doraise=True)
            print(f"OK: {target.relative_to(ROOT.parent)}")
        except py_compile.PyCompileError as exc:
            errors.append(f"{target}: {exc}")
            print(f"FAIL: {target.relative_to(ROOT.parent)}: {exc}", file=sys.stderr)
        except OSError as exc:
            errors.append(f"{target}: {exc}")
            print(f"FAIL: {target.relative_to(ROOT.parent)}: {exc}", file=sys.stderr)

    total = len(targets)
    failed = len(errors)
    passed = total - failed
    print(f"\nSummary: {passed}/{total} passed, {failed} failed")

    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
