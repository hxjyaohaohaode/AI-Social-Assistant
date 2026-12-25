"""滑块验证码工具。

设计要点
-------
- 模拟人类拖动滑块通过验证码（支持抖音/小红书/B站等平台滑块）
- 使用缓动函数生成非线性轨迹，避免线性运动被识别为机器人
- 在轨迹中加入随机抖动，模拟人类手部抖动
- 支持贝塞尔轨迹和分段轨迹两种模式
- 通过 Playwright Page 模拟鼠标按下/移动/释放

参考来源：MediaCrawler 项目架构思想（仅参考设计，未复制源码）
信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import asyncio
import random
from typing import List, Tuple

from .easing import get_easing


def generate_slider_track(
    distance: int,
    duration_ms: int = 800,
    easing_name: str = "ease_out_cubic",
    jitter: bool = True,
    jitter_range: int = 2,
) -> List[Tuple[int, int, int]]:
    """生成滑块拖动轨迹。

    生成 [t=0, x=0, y=0] 起点到 [t=duration_ms, x=distance, y=0] 终点的轨迹点序列。
    使用缓动函数让前期快、后期慢，模拟人类拖动行为。

    Args:
        distance: 拖动距离（像素）
        duration_ms: 拖动总时长（毫秒）
        easing_name: 缓动函数名称（默认 ease_out_cubic）
        jitter: 是否加入随机抖动
        jitter_range: y 轴抖动范围（像素，±此值）

    Returns:
        轨迹点列表，每项为 (t_ms, x_offset, y_offset)
    """
    if distance <= 0:
        return [(0, 0, 0)]

    easing = get_easing(easing_name)
    steps = max(20, duration_ms // 10)  # 每 10ms 一个点
    track: List[Tuple[int, int, int]] = []

    for i in range(steps + 1):
        t = i / steps
        eased_t = easing(t)
        x = int(distance * eased_t)
        y = 0
        if jitter and 0 < i < steps:
            y = random.randint(-jitter_range, jitter_range)
        t_ms = int(duration_ms * t)
        track.append((t_ms, x, y))

    # 确保终点精确
    track[-1] = (duration_ms, distance, 0)
    return track


def generate_overshoot_track(
    distance: int,
    overshoot: int = 5,
    duration_ms: int = 900,
    easing_name: str = "ease_out_quint",
) -> List[Tuple[int, int, int]]:
    """生成带过冲的滑块拖动轨迹（更接近人类）。

    模拟人类拖动时会略微过冲再回弹的行为：
    1. 拖动到 distance + overshoot
    2. 回弹到 distance

    Args:
        distance: 目标距离
        overshoot: 过冲距离（像素）
        duration_ms: 总时长
        easing_name: 缓动函数

    Returns:
        轨迹点列表
    """
    # 第一阶段：拖到过冲位置（占总时长 80%）
    phase1_duration = int(duration_ms * 0.8)
    phase1_track = generate_slider_track(
        distance=distance + overshoot,
        duration_ms=phase1_duration,
        easing_name=easing_name,
        jitter=True,
    )

    # 第二阶段：回弹到目标位置（占总时长 20%）
    phase2_duration = duration_ms - phase1_duration
    phase2_track = generate_slider_track(
        distance=-overshoot,
        duration_ms=phase2_duration,
        easing_name="ease_out_cubic",
        jitter=False,
    )

    # 调整第二阶段的时间偏移
    full_track = list(phase1_track)
    for t_ms, x, y in phase2_track[1:]:  # 跳过第一点避免重复
        full_track.append((phase1_duration + t_ms, distance + overshoot + x, y))

    return full_track


async def simulate_human_drag(
    page,
    slider_selector: str,
    distance: int,
    duration_ms: int = 800,
    use_overshoot: bool = True,
) -> None:
    """通过 Playwright Page 模拟人类拖动滑块。

    Args:
        page: Playwright Page 实例
        slider_selector: 滑块元素的 CSS 选择器
        distance: 需要拖动的距离（像素）
        duration_ms: 拖动总时长
        use_overshoot: 是否使用过冲轨迹
    """
    # 获取滑块元素位置
    slider = await page.query_selector(slider_selector)
    if slider is None:
        raise ValueError(f"滑块元素未找到: {slider_selector}")

    box = await slider.bounding_box()
    if box is None:
        raise ValueError("无法获取滑块元素的位置")

    start_x = box["x"] + box["width"] / 2
    start_y = box["y"] + box["height"] / 2

    # 生成轨迹
    if use_overshoot:
        track = generate_overshoot_track(distance=distance)
    else:
        track = generate_slider_track(distance=distance)

    # 模拟鼠标按下
    await page.mouse.move(start_x, start_y)
    await page.mouse.down()

    # 按轨迹移动
    prev_t = 0
    for t_ms, x_offset, y_offset in track:
        # 计算需要等待的时间
        wait_ms = max(0, t_ms - prev_t)
        if wait_ms > 0:
            await asyncio.sleep(wait_ms / 1000.0)
        prev_t = t_ms

        await page.mouse.move(start_x + x_offset, start_y + y_offset)

    # 模拟鼠标释放
    await asyncio.sleep(0.05)  # 释放前短暂停顿
    await page.mouse.up()


async def solve_slider_captcha(
    page,
    slider_selector: str = "#slider",
    gap_selector: str = ".gap",
    max_attempts: int = 3,
) -> bool:
    """尝试解决滑块验证码。

    通过计算滑块缺口的偏移距离，然后模拟人类拖动滑块到缺口位置。

    Args:
        page: Playwright Page 实例
        slider_selector: 滑块元素选择器
        gap_selector: 缺口元素选择器
        max_attempts: 最大尝试次数

    Returns:
        True 表示验证通过，False 表示失败
    """
    from ..core.logger import logger

    for attempt in range(1, max_attempts + 1):
        try:
            logger.info(f"尝试解决滑块验证码（第 {attempt}/{max_attempts} 次）")

            # 获取缺口元素位置
            gap = await page.query_selector(gap_selector)
            if gap is None:
                logger.warning("缺口元素未找到，可能验证码未出现")
                return False

            gap_box = await gap.bounding_box()
            slider = await page.query_selector(slider_selector)
            if slider is None or gap_box is None:
                return False

            slider_box = await slider.bounding_box()
            if slider_box is None:
                return False

            # 计算需要拖动的距离
            distance = int(gap_box["x"] - slider_box["x"])

            # 模拟拖动
            await simulate_human_drag(
                page=page,
                slider_selector=slider_selector,
                distance=distance,
                duration_ms=random.randint(700, 1200),
                use_overshoot=True,
            )

            # 等待验证结果
            await asyncio.sleep(1.5)

            # 检查验证是否通过（通过验证码元素是否消失判断）
            slider_still_exists = await page.query_selector(slider_selector)
            if slider_still_exists is None:
                logger.info("滑块验证码已通过")
                return True

            logger.warning(f"滑块验证未通过，将重试")
            await asyncio.sleep(0.5)

        except Exception as e:
            logger.error(f"滑块验证异常（尝试 {attempt}）: {e}")
            await asyncio.sleep(0.5)

    return False
