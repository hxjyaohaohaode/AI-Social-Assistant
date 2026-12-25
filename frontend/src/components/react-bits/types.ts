﻿﻿﻿/**
 * React Bits 组件库公共类型定义
 *
 * 设计说明：本文件集中定义跨组件复用的基础类型，避免 any，保证类型安全。
 * 所有类型均遵循《界面设计规范.md》的浅色主题与可访问性约束。
 */

import type { CSSProperties, ElementType, ReactNode, RefObject } from 'react';

/** 通用 className 类型，兼容字符串与条件拼接 */
export type ClassName = string | undefined | null | false;

/** 可接受的 HTML 元素或自定义组件类型 */
export type AsComponent = ElementType;

/** 透传给底层 DOM 的样式属性 */
export type StyleProps = CSSProperties;

/** 可被 ref 引用的滚动容器（window 或 HTMLElement） */
export type ScrollContainerRef = RefObject<HTMLElement | null> | null;

/** 常用事件回调签名 */
export type ItemClickHandler<TLabel = string> = (index: number, label: TLabel) => void;

/** 通用项选择回调 */
export type ItemSelectHandler<TItem = string> = (item: TItem, index: number) => void;

/** 句子完成回调（用于打字机类组件） */
export type SentenceCompleteHandler = (sentence: string, index: number) => void;

/**
 * 浅色主题色板常量。
 * 严格遵循《界面设计规范.md》：禁止纯硬色，使用近白色阶与经过灰度调和的中性色。
 * 这些常量供组件内 CSS 变量默认值引用，使用方仍可通过 props 覆盖。
 */
export const LIGHT_THEME_TOKENS = {
  /** 主背景：带暖意的米白 */
  surfaceBase: '#FAF9F7',
  /** 次背景：带冷意的灰白 */
  surfaceSubtle: '#F7F8FA',
  /** 卡片背景：燕麦白 */
  surfaceCard: '#F5F3EF',
  /** 悬浮背景：略亮的灰白 */
  surfaceRaised: '#FBFBFD',
  /** 主文字：深石墨（非纯黑） */
  textPrimary: '#1A1A1E',
  /** 次文字：中性灰 */
  textSecondary: '#5C5C63',
  /** 弱文字：浅灰 */
  textTertiary: '#8A8A92',
  /** 分隔线/边框：半透明深色 */
  borderSubtle: 'rgba(26, 26, 30, 0.10)',
  /** 中性分隔色 */
  divider: 'rgba(26, 26, 30, 0.14)',
  /** 主色：靛青（经过灰度调和） */
  accent: '#4A6FA5',
  /** 柔和紫：用于强调（经过灰度调和） */
  accentSoft: '#7C6FB0',
  /** 成功：柔和青绿 */
  success: '#4FB3A9',
  /** 警示：柔和琥珀 */
  warning: '#8B6210',
  /** 错误：柔和珊瑚 */
  error: '#C73E3E',
} as const;

/** ReactNode 类型重导出，便于组件 props 引用 */
export type { ReactNode };
