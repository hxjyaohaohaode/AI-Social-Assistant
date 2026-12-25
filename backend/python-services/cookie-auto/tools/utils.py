"""通用工具函数集合。

设计要点
-------
- 收集跨模块复用的小工具函数
- 每个函数职责单一、纯函数（无副作用）
- 类型注解完整，便于 IDE 提示

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import os
import re
import uuid
from pathlib import Path
from typing import Any, Iterable, Optional, TypeVar

T = TypeVar("T")


def ensure_dir(path: str | Path) -> str:
    """确保目录存在，不存在则创建。

    Args:
        path: 目录路径

    Returns:
        目录绝对路径字符串
    """
    p = Path(path)
    p.mkdir(parents=True, exist_ok=True)
    return str(p.resolve())


def safe_get(d: dict, path: str, default: Any = None) -> Any:
    """安全从嵌套字典取值。

    Args:
        d: 字典
        path: 点分隔路径（如 "user.profile.name"）
        default: 默认值

    Returns:
        找到的值或 default

    Examples:
        >>> safe_get({"a": {"b": 1}}, "a.b")
        1
        >>> safe_get({}, "a.b", "default")
        'default'
    """
    if not d or not path:
        return default

    current: Any = d
    for key in path.split("."):
        if not isinstance(current, dict):
            return default
        if key not in current:
            return default
        current = current[key]
    return current


def chunk_list(lst: list[T], chunk_size: int) -> Iterable[list[T]]:
    """将列表分块。

    Args:
        lst: 原列表
        chunk_size: 每块大小

    Yields:
        每次返回一块子列表

    Examples:
        >>> list(chunk_list([1,2,3,4,5], 2))
        [[1, 2], [3, 4], [5]]
    """
    if chunk_size <= 0:
        raise ValueError("chunk_size 必须大于 0")

    for i in range(0, len(lst), chunk_size):
        yield lst[i:i + chunk_size]


def flatten(nested: Iterable[Iterable[T]]) -> list[T]:
    """将嵌套列表展平一层。

    Args:
        nested: 嵌套可迭代对象

    Returns:
        展平后的列表

    Examples:
        >>> flatten([[1, 2], [3, 4]])
        [1, 2, 3, 4]
    """
    return [item for sub in nested for item in sub]


def generate_uuid(with_hyphens: bool = True) -> str:
    """生成 UUID 字符串。

    Args:
        with_hyphens: 是否包含连字符

    Returns:
        UUID 字符串
    """
    u = str(uuid.uuid4())
    return u if with_hyphens else u.replace("-", "")


def sanitize_filename(name: str, max_length: int = 100) -> str:
    """清理文件名，移除非法字符。

    Args:
        name: 原始文件名
        max_length: 最大长度（避免文件系统限制）

    Returns:
        清理后的文件名
    """
    if not name:
        return "unnamed"

    # Windows 非法字符：\ / : * ? " < > |
    # 替换为下划线
    sanitized = re.sub(r'[\\/:*?"<>|]', "_", name)

    # 移除前后空格与点
    sanitized = sanitized.strip(". ")

    # 截断长度
    if len(sanitized) > max_length:
        # 保留扩展名
        base, ext = os.path.splitext(sanitized)
        max_base = max_length - len(ext)
        sanitized = base[:max_base] + ext

    return sanitized or "unnamed"


# 安全文件名校验模式（A2：防路径穿越/注入，platform/account 等拼文件名的字段必须匹配）
SAFE_NAME_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def validate_safe_name(name: str, field_name: str = "name") -> str:
    """校验用于拼接文件路径的安全名称（platform / account 等）。

    规则：
        - 仅允许字母、数字、下划线、连字符
        - 长度 1~64
        - 不满足时抛 ValueError（API 层转换为 HTTP 422）

    Args:
        name: 待校验的名称
        field_name: 字段名（用于错误信息定位）

    Returns:
        原样返回校验通过的名称

    Raises:
        ValueError: 名称包含非法字符或超长
    """
    if not isinstance(name, str) or not SAFE_NAME_PATTERN.match(name):
        raise ValueError(
            f"非法 {field_name}: 仅允许字母/数字/下划线/连字符（1~64 位），"
            f"拒绝值前缀={str(name)[:16]!r}"
        )
    return name


def ensure_path_within(path: Path, parent_dir: Path) -> Path:
    """确保 path 解析后仍位于 parent_dir 内（防穿越双保险第二层）。

    调用方应先用 validate_safe_name 校验文件名组成部分，
    本函数作为写入前的最后一道防线。

    Args:
        path: 目标文件路径
        parent_dir: 允许写入的目录

    Returns:
        解析后的目标文件路径

    Raises:
        ValueError: 解析后的路径逃逸出 parent_dir
    """
    resolved = Path(path).resolve()
    allowed = Path(parent_dir).resolve()
    if resolved != allowed and allowed not in resolved.parents:
        raise ValueError(f"路径越界: {resolved} 不在允许目录 {allowed} 内")
    return resolved


def mask_sensitive(text: str, visible_start: int = 4, visible_end: int = 4) -> str:
    """脱敏字符串（保留首尾，中间用 * 替换）。

    Args:
        text: 原始文本
        visible_start: 保留开头字符数
        visible_end: 保留结尾字符数

    Returns:
        脱敏后的字符串
    """
    if not text:
        return ""
    if len(text) <= visible_start + visible_end:
        return "*" * len(text)

    masked_len = len(text) - visible_start - visible_end
    return text[:visible_start] + "*" * masked_len + text[-visible_end:]


def parse_bool(value: Any, default: bool = False) -> bool:
    """将任意值解析为布尔值。

    Args:
        value: 原始值（字符串/数字/布尔）
        default: 无法解析时的默认值

    Returns:
        解析后的布尔值
    """
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, str):
        return value.lower().strip() in ("true", "1", "yes", "on", "y", "t")
    return default


def truncate(text: str, max_length: int, suffix: str = "...") -> str:
    """截断字符串到指定长度。

    Args:
        text: 原始文本
        max_length: 最大长度（含 suffix）
        suffix: 截断后缀

    Returns:
        截断后的字符串
    """
    if not text or len(text) <= max_length:
        return text
    if max_length <= len(suffix):
        return suffix[:max_length]
    return text[:max_length - len(suffix)] + suffix


__all__ = [
    "ensure_dir",
    "safe_get",
    "chunk_list",
    "flatten",
    "generate_uuid",
    "sanitize_filename",
    "validate_safe_name",
    "ensure_path_within",
    "mask_sensitive",
    "parse_bool",
    "truncate",
]
