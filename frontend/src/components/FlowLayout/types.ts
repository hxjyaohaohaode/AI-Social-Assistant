import type { CSSProperties } from 'react';

/**
 * FlowLayout 类型定义与工具函数
 *
 * 提取自 FlowLayout.tsx，包含：
 * - FlowLayoutProps：组件对外暴露的 19 个可选配置项
 * - RGB：归一化颜色结构（0-1 浮点）
 * - hexToRGB：hex 字符串转 RGB，兼容 #RGB 与 #RRGGBB
 *
 * 设计规范引用：
 * - 2.2 纯硬色禁令：默认色 #4A6FA5 经灰度调和的靛青
 * - 三、正确性验证：所有参数与默认值与主组件保持一致
 */

export interface FlowLayoutProps {
  /** 容器额外类名 */
  className?: string;
  /** 容器内联样式 */
  style?: CSSProperties;
  /** 光束水平偏移（0-1），默认 0.1 */
  horizontalBeamOffset?: number;
  /** 光束垂直偏移（0-1），默认 0.0 */
  verticalBeamOffset?: number;
  /** 光束水平尺寸因子，默认 0.5 */
  horizontalSizing?: number;
  /** 光束垂直尺寸因子，默认 2.0 */
  verticalSizing?: number;
  /** 微条纹密度，默认 1 */
  wispDensity?: number;
  /** 微条纹速度，默认 15.0 */
  wispSpeed?: number;
  /** 微条纹亮度，默认 5.0 */
  wispIntensity?: number;
  /** 流动调制速度，默认 0.35 */
  flowSpeed?: number;
  /** 流动调制强度，默认 0.25 */
  flowStrength?: number;
  /** 体积雾强度，默认 0.45 */
  fogIntensity?: number;
  /** 雾噪波空间尺度，默认 0.3 */
  fogScale?: number;
  /** 雾场漂移速度，默认 0.6 */
  fogFallSpeed?: number;
  /** 鼠标倾斜强度，默认 0.01 */
  mouseTiltStrength?: number;
  /** 鼠标平滑时间（秒），默认 0.0 */
  mouseSmoothTime?: number;
  /** 光束衰减整形，默认 1.1 */
  decay?: number;
  /** 衰减起始半径，默认 1.2 */
  falloffStart?: number;
  /** 设备像素比覆盖（默认使用 window.devicePixelRatio） */
  dpr?: number;
  /** 光束颜色（hex），默认 #4A6FA5 主色靛青 */
  color?: string;
}

/** 归一化 RGB 颜色（每个通道 0-1 浮点） */
export interface RGB {
  r: number;
  g: number;
  b: number;
}

/**
 * 将 hex 颜色字符串转换为归一化 RGB 对象
 *
 * 支持格式：
 * - #RGB（短格式，每位扩展为两位）
 * - #RRGGBB（标准格式）
 * - RGB / RRGGBB（无 # 前缀）
 *
 * 解析失败时回退到白色 (1, 1, 1)。
 */
export function hexToRGB(hex: string): RGB {
  let c = hex.trim();
  if (c.charAt(0) === '#') c = c.slice(1);
  if (c.length === 3) {
    c = c
      .split('')
      .map((x) => x + x)
      .join('');
  }
  const n = parseInt(c, 16) || 0xffffff;
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}
