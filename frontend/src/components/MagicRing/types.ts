import type { CSSProperties } from 'react';
import type * as THREE from 'three';

/**
 * MagicRing 组件 Props
 *
 * 设计规范引用：
 * - 2.5 色彩语义系统：color/colorTwo 为光环主次色，使用经灰度调和的色值
 * - 6.5 无障碍动效：通过 prefers-reduced-motion 降级（由引擎 Hook 处理）
 */
export interface MagicRingProps {
  /** 光环主色（默认靛青，经过灰度调和） */
  color?: string;
  /** 光环次色（默认柔和紫，光环在两色间插值） */
  colorTwo?: string;
  /** 同心环数量（1-10） */
  ringCount?: number;
  /** 动画速度倍率 */
  speed?: number;
  /** 光晕衰减：值越大光晕越紧凑 */
  attenuation?: number;
  /** 环线粗细 */
  lineThickness?: number;
  /** 最内层环半径（归一化） */
  baseRadius?: number;
  /** 相邻环间距 */
  radiusStep?: number;
  /** 环随时间扩张速率 */
  scaleRate?: number;
  /** 整体不透明度（0-1） */
  opacity?: number;
  /** CSS 模糊（像素），产生泛光效果 */
  blur?: number;
  /** 胶片噪声强度 */
  noiseAmount?: number;
  /** 静态旋转角度（度） */
  rotation?: number;
  /** 每环角切指数基 */
  ringGap?: number;
  /** 环淡入时长（周期内） */
  fadeIn?: number;
  /** 环淡出起始（周期内） */
  fadeOut?: number;
  /** 是否跟随鼠标 */
  followMouse?: boolean;
  /** 鼠标跟随强度 */
  mouseInfluence?: number;
  /** 悬停缩放倍率 */
  hoverScale?: number;
  /** 每环视差深度 */
  parallax?: number;
  /** 点击是否触发亮度脉冲 */
  clickBurst?: boolean;
  /** 容器内联样式 */
  style?: CSSProperties;
  /** 附加类名 */
  className?: string;
}

/** 着色器 uniforms 类型 */
export interface RingUniforms {
  [key: string]: { value: unknown };
  uTime: { value: number };
  uAttenuation: { value: number };
  uResolution: { value: THREE.Vector2 };
  uColor: { value: THREE.Color };
  uColorTwo: { value: THREE.Color };
  uLineThickness: { value: number };
  uBaseRadius: { value: number };
  uRadiusStep: { value: number };
  uScaleRate: { value: number };
  uRingCount: { value: number };
  uOpacity: { value: number };
  uNoiseAmount: { value: number };
  uRotation: { value: number };
  uRingGap: { value: number };
  uFadeIn: { value: number };
  uFadeOut: { value: number };
  uMouse: { value: THREE.Vector2 };
  uMouseInfluence: { value: number };
  uHoverAmount: { value: number };
  uHoverScale: { value: number };
  uParallax: { value: number };
  uBurst: { value: number };
}

/** 运行时 props 引用（避免重建 WebGL 上下文） */
export interface PropsRef {
  color: string;
  colorTwo: string;
  speed: number;
  ringCount: number;
  attenuation: number;
  lineThickness: number;
  baseRadius: number;
  radiusStep: number;
  scaleRate: number;
  opacity: number;
  noiseAmount: number;
  rotation: number;
  ringGap: number;
  fadeIn: number;
  fadeOut: number;
  followMouse: boolean;
  mouseInfluence: number;
  hoverScale: number;
  parallax: number;
  clickBurst: boolean;
}
