"""缓动函数集合。

设计要点
-------
- 实现常见的缓动函数（ease_in / ease_out / ease_in_out / cubic / quartic / quintic / sine / exponential）
- 每个函数接收 t∈[0,1] 返回缓动后的值，t=0 返回 0，t=1 返回 1
- 用于模拟人类拖动滑块时的非线性运动，避免线性运动被识别为机器人

参考来源：Robert Penner 的缓动函数公式（公开数学公式，无版权风险）
信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import math
from typing import Callable


def ease_in_quad(t: float) -> float:
    """二次方加速缓动：t^2。"""
    return t * t


def ease_out_quad(t: float) -> float:
    """二次方减速缓动：t * (2 - t)。"""
    return t * (2 - t)


def ease_in_out_quad(t: float) -> float:
    """二次方加速减速缓动。"""
    if t < 0.5:
        return 2 * t * t
    return -1 + (4 - 2 * t) * t


def ease_in_cubic(t: float) -> float:
    """三次方加速缓动：t^3。"""
    return t * t * t


def ease_out_cubic(t: float) -> float:
    """三次方减速缓动：(t-1)^3 + 1。"""
    return (t - 1) ** 3 + 1


def ease_in_out_cubic(t: float) -> float:
    """三次方加速减速缓动。"""
    if t < 0.5:
        return 4 * t * t * t
    return (t - 1) * (2 * t - 2) ** 2 + 1


def ease_in_quart(t: float) -> float:
    """四次方加速缓动：t^4。"""
    return t * t * t * t


def ease_out_quart(t: float) -> float:
    """四次方减速缓动：1 - (t-1)^4。"""
    return 1 - (t - 1) ** 4


def ease_in_out_quart(t: float) -> float:
    """四次方加速减速缓动。"""
    if t < 0.5:
        return 8 * t * t * t * t
    return 1 - 8 * (t - 1) ** 4


def ease_in_quint(t: float) -> float:
    """五次方加速缓动：t^5。"""
    return t ** 5


def ease_out_quint(t: float) -> float:
    """五次方减速缓动：1 - (t-1)^5。"""
    return 1 - (t - 1) ** 5


def ease_in_out_quint(t: float) -> float:
    """五次方加速减速缓动。"""
    if t < 0.5:
        return 16 * t ** 5
    return 1 + 16 * (t - 1) ** 5


def ease_in_sine(t: float) -> float:
    """正弦加速缓动：1 - cos(t * π/2)。"""
    return 1 - math.cos((t * math.pi) / 2)


def ease_out_sine(t: float) -> float:
    """正弦减速缓动：sin(t * π/2)。"""
    return math.sin((t * math.pi) / 2)


def ease_in_out_sine(t: float) -> float:
    """正弦加速减速缓动：-(cos(π*t) - 1) / 2。"""
    return -(math.cos(math.pi * t) - 1) / 2


def ease_in_expo(t: float) -> float:
    """指数加速缓动：2^(10*(t-1))。"""
    if t == 0:
        return 0.0
    return 2 ** (10 * (t - 1))


def ease_out_expo(t: float) -> float:
    """指数减速缓动：1 - 2^(-10*t)。"""
    if t == 1:
        return 1.0
    return 1 - 2 ** (-10 * t)


def ease_in_out_expo(t: float) -> float:
    """指数加速减速缓动。"""
    if t == 0:
        return 0.0
    if t == 1:
        return 1.0
    if t < 0.5:
        return 2 ** (20 * t - 10) / 2
    return (2 - 2 ** (-20 * t + 10)) / 2


# 缓动函数注册表（按名称索引）
EASING_FUNCTIONS: dict[str, Callable[[float], float]] = {
    "linear": lambda t: t,
    "ease_in_quad": ease_in_quad,
    "ease_out_quad": ease_out_quad,
    "ease_in_out_quad": ease_in_out_quad,
    "ease_in_cubic": ease_in_cubic,
    "ease_out_cubic": ease_out_cubic,
    "ease_in_out_cubic": ease_in_out_cubic,
    "ease_in_quart": ease_in_quart,
    "ease_out_quart": ease_out_quart,
    "ease_in_out_quart": ease_in_out_quart,
    "ease_in_quint": ease_in_quint,
    "ease_out_quint": ease_out_quint,
    "ease_in_out_quint": ease_in_out_quint,
    "ease_in_sine": ease_in_sine,
    "ease_out_sine": ease_out_sine,
    "ease_in_out_sine": ease_in_out_sine,
    "ease_in_expo": ease_in_expo,
    "ease_out_expo": ease_out_expo,
    "ease_in_out_expo": ease_in_out_expo,
}


def get_easing(name: str) -> Callable[[float], float]:
    """按名称获取缓动函数。

    Args:
        name: 缓动函数名称（如 "ease_out_cubic"）

    Returns:
        缓动函数 callable

    Raises:
        KeyError: 未知名称
    """
    if name not in EASING_FUNCTIONS:
        raise KeyError(
            f"未知缓动函数: {name}，支持: {list(EASING_FUNCTIONS.keys())}"
        )
    return EASING_FUNCTIONS[name]
