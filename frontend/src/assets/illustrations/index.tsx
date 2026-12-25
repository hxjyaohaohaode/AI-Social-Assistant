/**
 * 空状态插画集（Task 33 SubTask 33.2）
 *
 * 提供 6 种语义化空状态插画，作为 React SVG 组件直接渲染：
 *   - EmptyData    暂无数据（空图表/文档）
 *   - EmptySearch  暂无搜索结果（放大镜 + 空结果）
 *   - EmptyMessage 暂无消息（空对话气泡）
 *   - EmptyTask    暂无任务（空清单）
 *   - EmptyAsset   暂无素材（空画框/文件夹）
 *   - EmptyError   出错了（断线/警告）
 *
 * 设计原则（依据《界面设计规范.md》第五章 5.4 插画级图形）：
 *   1. 色彩与界面整体色调和谐，仅使用品牌色系（#4A6FA5 / #3D7A6E / #E8A838）与中性灰阶；
 *   2. 风格统一：线性 + 极淡填充，圆角端点，2px 描边基准；
 *   3. 细节丰富经得起细看，禁止"扁平小人 + 几何形状"的廉价风格；
 *   4. 无障碍：每个插画含 <title> 与 <desc>，role="img"。
 *
 * 截止时间：2026-07-16
 */
import React from 'react';

export interface IllustrationProps {
  /** 尺寸（px），宽高相等，默认 160 */
  size?: number;
  /** 自定义类名 */
  className?: string;
  /** 自定义内联样式 */
  style?: React.CSSProperties;
}

const PRIMARY = '#4A6FA5';
const SECONDARY = '#3D7A6E';
const ACCENT = '#E8A838';
const NEUTRAL_MID = '#B5B4B0';
const NEUTRAL_LIGHT = '#E8E7E3';

/** 暂无数据：空图表与悬浮文档 */
export const EmptyData: React.FC<IllustrationProps> = ({ size = 160, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 160 160" fill="none" role="img" aria-label="暂无数据" className={className} style={style}>
    <title>暂无数据</title>
    <desc>空图表与文档，表达数据尚未生成</desc>
    <ellipse cx="80" cy="138" rx="48" ry="6" fill={NEUTRAL_LIGHT} />
    <rect x="34" y="44" width="64" height="80" rx="8" fill="#FAF9F7" stroke={NEUTRAL_MID} strokeWidth="2" />
    <path d="M46 68 L 86 68 M46 82 L 78 82 M46 96 L 82 96" stroke={NEUTRAL_LIGHT} strokeWidth="2.5" strokeLinecap="round" />
    <rect x="74" y="30" width="48" height="60" rx="8" fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2" />
    <path d="M84 50 L 112 50 M84 62 L 108 62 M84 74 L 112 74" stroke={PRIMARY} strokeWidth="2" strokeLinecap="round" opacity="0.6" />
    <circle cx="122" cy="46" r="4" fill={ACCENT} opacity="0.7" />
    <path d="M96 110 L 104 102 L 112 110" stroke={SECONDARY} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.7" />
  </svg>
);

/** 暂无搜索结果：放大镜与空状态 */
export const EmptySearch: React.FC<IllustrationProps> = ({ size = 160, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 160 160" fill="none" role="img" aria-label="暂无搜索结果" className={className} style={style}>
    <title>暂无搜索结果</title>
    <desc>放大镜与空列表，表达未匹配到内容</desc>
    <ellipse cx="80" cy="138" rx="48" ry="6" fill={NEUTRAL_LIGHT} />
    <circle cx="72" cy="72" r="34" fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2.5" />
    <path d="M96 96 L 118 118" stroke={PRIMARY} strokeWidth="3" strokeLinecap="round" />
    <path d="M58 72 Q 72 60 86 72" stroke={NEUTRAL_MID} strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.6" />
    <circle cx="72" cy="80" r="3" fill={NEUTRAL_MID} opacity="0.5" />
    <rect x="50" y="118" width="60" height="6" rx="3" fill={NEUTRAL_LIGHT} />
    <circle cx="118" cy="48" r="5" fill={ACCENT} opacity="0.7" />
  </svg>
);

/** 暂无消息：空对话气泡 */
export const EmptyMessage: React.FC<IllustrationProps> = ({ size = 160, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 160 160" fill="none" role="img" aria-label="暂无消息" className={className} style={style}>
    <title>暂无消息</title>
    <desc>空对话气泡，表达尚无沟通记录</desc>
    <ellipse cx="80" cy="138" rx="48" ry="6" fill={NEUTRAL_LIGHT} />
    <path d="M40 50 Q 40 38 52 38 L 108 38 Q 120 38 120 50 L 120 90 Q 120 102 108 102 L 70 102 L 56 116 L 58 102 L 52 102 Q 40 102 40 90 Z"
          fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2" />
    <circle cx="64" cy="70" r="4" fill={NEUTRAL_LIGHT} />
    <circle cx="80" cy="70" r="4" fill={NEUTRAL_LIGHT} />
    <circle cx="96" cy="70" r="4" fill={NEUTRAL_LIGHT} />
    <path d="M128 64 Q 134 64 134 70 L 134 96 Q 134 102 128 102 L 122 102" stroke={SECONDARY} strokeWidth="2" fill="none" opacity="0.6" />
    <circle cx="130" cy="48" r="4" fill={ACCENT} opacity="0.7" />
  </svg>
);

/** 暂无任务：空清单 */
export const EmptyTask: React.FC<IllustrationProps> = ({ size = 160, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 160 160" fill="none" role="img" aria-label="暂无任务" className={className} style={style}>
    <title>暂无任务</title>
    <desc>空清单与勾选框，表达任务列表为空</desc>
    <ellipse cx="80" cy="138" rx="48" ry="6" fill={NEUTRAL_LIGHT} />
    <rect x="44" y="36" width="72" height="92" rx="8" fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2" />
    <path d="M44 56 L 116 56" stroke={NEUTRAL_LIGHT} strokeWidth="1.5" />
    <rect x="54" y="66" width="10" height="10" rx="2" fill="none" stroke={NEUTRAL_MID} strokeWidth="1.8" />
    <path d="M70 71 L 100 71" stroke={NEUTRAL_LIGHT} strokeWidth="2" strokeLinecap="round" />
    <rect x="54" y="84" width="10" height="10" rx="2" fill="none" stroke={NEUTRAL_MID} strokeWidth="1.8" />
    <path d="M70 89 L 96 89" stroke={NEUTRAL_LIGHT} strokeWidth="2" strokeLinecap="round" />
    <rect x="54" y="102" width="10" height="10" rx="2" fill="none" stroke={NEUTRAL_MID} strokeWidth="1.8" />
    <path d="M70 107 L 92 107" stroke={NEUTRAL_LIGHT} strokeWidth="2" strokeLinecap="round" />
    <circle cx="116" cy="48" r="6" fill={SECONDARY} opacity="0.85" />
    <path d="M113 48 L 115.5 50.5 L 119 47" stroke="#FAF9F7" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** 暂无素材：空画框/文件夹 */
export const EmptyAsset: React.FC<IllustrationProps> = ({ size = 160, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 160 160" fill="none" role="img" aria-label="暂无素材" className={className} style={style}>
    <title>暂无素材</title>
    <desc>空画框与图像占位，表达素材库为空</desc>
    <ellipse cx="80" cy="138" rx="48" ry="6" fill={NEUTRAL_LIGHT} />
    <path d="M44 56 Q 44 48 52 48 L 70 48 L 76 56 L 108 56 Q 116 56 116 64 L 116 108 Q 116 116 108 116 L 52 116 Q 44 116 44 108 Z"
          fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2" />
    <rect x="56" y="68" width="48" height="32" rx="3" fill={NEUTRAL_LIGHT} opacity="0.6" />
    <circle cx="70" cy="80" r="5" fill={ACCENT} opacity="0.6" />
    <path d="M60 96 L 72 84 L 82 92 L 92 80 L 102 92 L 102 96 Z" fill={SECONDARY} opacity="0.5" />
    <circle cx="116" cy="50" r="5" fill={PRIMARY} opacity="0.7" />
  </svg>
);

/** 出错了：断线/警告 */
export const EmptyError: React.FC<IllustrationProps> = ({ size = 160, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 160 160" fill="none" role="img" aria-label="出错了" className={className} style={style}>
    <title>出错了</title>
    <desc>断开的连接与警告标识，表达发生错误</desc>
    <ellipse cx="80" cy="138" rx="48" ry="6" fill={NEUTRAL_LIGHT} />
    <circle cx="80" cy="74" r="36" fill="#FAF9F7" stroke={ACCENT} strokeWidth="2.5" />
    <path d="M80 54 L 80 82" stroke={ACCENT} strokeWidth="3" strokeLinecap="round" />
    <circle cx="80" cy="92" r="2.5" fill={ACCENT} />
    <path d="M44 50 L 56 50 M48 44 L 52 56" stroke={NEUTRAL_MID} strokeWidth="1.8" strokeLinecap="round" opacity="0.6" />
    <path d="M104 50 L 116 50 M108 44 L 112 56" stroke={NEUTRAL_MID} strokeWidth="1.8" strokeLinecap="round" opacity="0.6" />
    <path d="M58 116 L 66 124 M102 116 L 94 124" stroke={NEUTRAL_LIGHT} strokeWidth="2" strokeLinecap="round" />
    <circle cx="120" cy="48" r="4" fill={PRIMARY} opacity="0.6" />
  </svg>
);

/** 插画类型联合 */
export type IllustrationType = 'data' | 'search' | 'message' | 'task' | 'asset' | 'error';

/** 插画组件映射表 */
export const illustrationMap: Record<IllustrationType, React.FC<IllustrationProps>> = {
  data: EmptyData,
  search: EmptySearch,
  message: EmptyMessage,
  task: EmptyTask,
  asset: EmptyAsset,
  error: EmptyError,
};
