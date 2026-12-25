/**
 * 引导/onboarding 图集（Task 33 SubTask 33.5）
 *
 * 提供 4 个引导页 SVG 插画，对应产品核心流程的四个阶段：
 *   - OnboardingCreate  采集与创作引导
 *   - OnboardingPublish 发布与矩阵引导
 *   - OnboardingAnalyze 数据分析引导
 *   - OnboardingAssistant 智能助手引导
 *
 * 设计原则：与品牌插画集风格统一，色彩和谐，细节丰富，无障碍标注完整。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.5
 * 截止时间：2026-07-16
 */
import React from 'react';

export interface OnboardingIllustrationProps {
  /** 尺寸（px），宽高相等，默认 240 */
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

/** 采集与创作引导：展示采集热点 → AI 创作的流程 */
export const OnboardingCreate: React.FC<OnboardingIllustrationProps> = ({ size = 240, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 240 240" fill="none" role="img" aria-label="采集与创作引导" className={className} style={style}>
    <title>采集与创作</title>
    <desc>展示从热点采集到 AI 创作的核心流程</desc>
    <ellipse cx="120" cy="210" rx="72" ry="8" fill={NEUTRAL_LIGHT} />
    {/* 采集卡片 */}
    <rect x="36" y="60" width="72" height="56" rx="10" fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2" />
    <circle cx="54" cy="80" r="6" fill={ACCENT} opacity="0.8" />
    <path d="M68 80 L 96 80 M68 90 L 90 90 M68 100 L 96 100" stroke={NEUTRAL_LIGHT} strokeWidth="2" strokeLinecap="round" />
    <text x="72" y="50" fontSize="11" fill={PRIMARY} fontWeight="600">采集</text>
    {/* 箭头连接 */}
    <path d="M112 88 L 138 88" stroke={SECONDARY} strokeWidth="2" strokeLinecap="round" />
    <path d="M132 82 L 138 88 L 132 94" stroke={SECONDARY} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    {/* AI 创作卡片 */}
    <rect x="140" y="60" width="72" height="56" rx="10" fill="#FAF9F7" stroke={SECONDARY} strokeWidth="2" />
    <path d="M160 82 L 180 82 M160 92 L 192 92 M160 102 L 184 102" stroke={SECONDARY} strokeWidth="2" strokeLinecap="round" opacity="0.7" />
    <text x="158" y="50" fontSize="11" fill={SECONDARY} fontWeight="600">AI 创作</text>
    {/* 下方：生成的内容预览 */}
    <rect x="60" y="136" width="48" height="48" rx="8" fill={NEUTRAL_LIGHT} opacity="0.4" />
    <path d="M68 168 L 80 156 L 90 164 L 100 152 L 100 168 Z" fill={SECONDARY} opacity="0.5" />
    <circle cx="100" cy="148" r="4" fill={ACCENT} opacity="0.7" />
    <rect x="120" y="136" width="48" height="48" rx="8" fill={NEUTRAL_LIGHT} opacity="0.4" />
    <path d="M128 168 L 140 156 L 150 164 L 160 152 L 160 168 Z" fill={PRIMARY} opacity="0.5" />
    <circle cx="160" cy="148" r="4" fill={ACCENT} opacity="0.7" />
    {/* 装饰光点 */}
    <circle cx="200" cy="48" r="4" fill={ACCENT} opacity="0.6" />
    <circle cx="40" cy="160" r="3" fill={PRIMARY} opacity="0.4" />
  </svg>
);

/** 发布与矩阵引导：展示多平台矩阵分发 */
export const OnboardingPublish: React.FC<OnboardingIllustrationProps> = ({ size = 240, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 240 240" fill="none" role="img" aria-label="发布与矩阵引导" className={className} style={style}>
    <title>发布与矩阵</title>
    <desc>展示内容向多平台矩阵分发的能力</desc>
    <ellipse cx="120" cy="210" rx="72" ry="8" fill={NEUTRAL_LIGHT} />
    {/* 中心发布节点 */}
    <circle cx="120" cy="100" r="28" fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2.5" />
    <path d="M120 88 L 120 112 M108 100 L 132 100" stroke={PRIMARY} strokeWidth="3" strokeLinecap="round" />
    {/* 连接线 */}
    <path d="M100 82 Q 70 60 50 56" stroke={NEUTRAL_MID} strokeWidth="1.5" fill="none" strokeDasharray="3 3" />
    <path d="M140 82 Q 170 60 190 56" stroke={NEUTRAL_MID} strokeWidth="1.5" fill="none" strokeDasharray="3 3" />
    <path d="M100 118 Q 70 140 50 148" stroke={NEUTRAL_MID} strokeWidth="1.5" fill="none" strokeDasharray="3 3" />
    <path d="M140 118 Q 170 140 190 148" stroke={NEUTRAL_MID} strokeWidth="1.5" fill="none" strokeDasharray="3 3" />
    {/* 四个平台节点 */}
    <circle cx="44" cy="52" r="16" fill="#FAF9F7" stroke={SECONDARY} strokeWidth="2" />
    <rect x="38" y="46" width="12" height="12" rx="2" fill={SECONDARY} opacity="0.6" />
    <circle cx="196" cy="52" r="16" fill="#FAF9F7" stroke={ACCENT} strokeWidth="2" />
    <circle cx="196" cy="52" r="6" fill={ACCENT} opacity="0.6" />
    <circle cx="44" cy="152" r="16" fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2" />
    <path d="M38 152 L 50 152 M44 146 L 44 158" stroke={PRIMARY} strokeWidth="2" strokeLinecap="round" opacity="0.6" />
    <circle cx="196" cy="152" r="16" fill="#FAF9F7" stroke={SECONDARY} strokeWidth="2" />
    <path d="M190 152 L 202 152" stroke={SECONDARY} strokeWidth="2" strokeLinecap="round" opacity="0.6" />
    {/* 装饰光点 */}
    <circle cx="120" cy="44" r="3" fill={ACCENT} opacity="0.6" />
    <circle cx="200" cy="100" r="3" fill={PRIMARY} opacity="0.4" />
  </svg>
);

/** 数据分析引导：展示多维度数据看板 */
export const OnboardingAnalyze: React.FC<OnboardingIllustrationProps> = ({ size = 240, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 240 240" fill="none" role="img" aria-label="数据分析引导" className={className} style={style}>
    <title>数据分析</title>
    <desc>展示多维度数据可视化与洞察分析能力</desc>
    <ellipse cx="120" cy="210" rx="72" ry="8" fill={NEUTRAL_LIGHT} />
    {/* 数据看板外框 */}
    <rect x="44" y="48" width="152" height="120" rx="12" fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2" />
    {/* 顶部标签栏 */}
    <rect x="44" y="48" width="152" height="20" rx="12" fill={PRIMARY} fillOpacity="0.06" />
    <circle cx="56" cy="58" r="3" fill={ACCENT} opacity="0.7" />
    <path d="M66 58 L 100 58" stroke={NEUTRAL_LIGHT} strokeWidth="1.5" strokeLinecap="round" />
    {/* 柱状图 */}
    <rect x="60" y="108" width="12" height="32" rx="2" fill={PRIMARY} opacity="0.7" />
    <rect x="78" y="92" width="12" height="48" rx="2" fill={PRIMARY} opacity="0.8" />
    <rect x="96" y="100" width="12" height="40" rx="2" fill={SECONDARY} opacity="0.7" />
    <rect x="114" y="84" width="12" height="56" rx="2" fill={SECONDARY} opacity="0.8" />
    {/* 折线图 */}
    <path d="M140 124 L 156 108 L 172 116 L 184 96" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    <circle cx="140" cy="124" r="3" fill={ACCENT} />
    <circle cx="156" cy="108" r="3" fill={ACCENT} />
    <circle cx="172" cy="116" r="3" fill={ACCENT} />
    <circle cx="184" cy="96" r="3" fill={ACCENT} />
    {/* 底部数据指标 */}
    <rect x="60" y="150" width="40" height="4" rx="2" fill={NEUTRAL_LIGHT} />
    <rect x="108" y="150" width="30" height="4" rx="2" fill={NEUTRAL_LIGHT} />
    <rect x="146" y="150" width="36" height="4" rx="2" fill={NEUTRAL_LIGHT} />
    {/* 装饰光点 */}
    <circle cx="196" cy="40" r="4" fill={ACCENT} opacity="0.6" />
    <circle cx="40" cy="120" r="3" fill={SECONDARY} opacity="0.4" />
  </svg>
);

/** 智能助手引导：展示 AI 助手多轮对话与任务执行 */
export const OnboardingAssistant: React.FC<OnboardingIllustrationProps> = ({ size = 240, className, style }) => (
  <svg width={size} height={size} viewBox="0 0 240 240" fill="none" role="img" aria-label="智能助手引导" className={className} style={style}>
    <title>智能助手</title>
    <desc>展示 AI 智能助手的对话与任务执行能力</desc>
    <ellipse cx="120" cy="210" rx="72" ry="8" fill={NEUTRAL_LIGHT} />
    {/* 助手主体：圆形球体 */}
    <circle cx="120" cy="100" r="40" fill="#FAF9F7" stroke={PRIMARY} strokeWidth="2.5" />
    {/* 助手"面部"：两只眼睛 + 微笑 */}
    <circle cx="108" cy="92" r="4" fill={PRIMARY} />
    <circle cx="132" cy="92" r="4" fill={PRIMARY} />
    <path d="M108 108 Q 120 116 132 108" stroke={PRIMARY} strokeWidth="2.5" strokeLinecap="round" fill="none" />
    {/* 头顶光环（AI 标识） */}
    <ellipse cx="120" cy="64" rx="20" ry="4" fill="none" stroke={ACCENT} strokeWidth="2" opacity="0.7" />
    <circle cx="120" cy="58" r="3" fill={ACCENT} opacity="0.8" />
    {/* 左侧：用户消息气泡 */}
    <path d="M36 80 Q 36 72 44 72 L 76 72 Q 84 72 84 80 L 84 100 Q 84 108 76 108 L 60 108 L 52 116 L 54 108 L 44 108 Q 36 108 36 100 Z"
          fill="#FAF9F7" stroke={SECONDARY} strokeWidth="1.5" />
    <path d="M44 84 L 76 84 M44 92 L 70 92 M44 100 L 72 100" stroke={NEUTRAL_LIGHT} strokeWidth="1.5" strokeLinecap="round" />
    {/* 右侧：助手回复气泡 */}
    <path d="M156 120 Q 156 112 164 112 L 196 112 Q 204 112 204 120 L 204 140 Q 204 148 196 148 L 176 148 L 168 156 L 170 148 L 164 148 Q 156 148 156 140 Z"
          fill="#FAF9F7" stroke={PRIMARY} strokeWidth="1.5" />
    <path d="M164 124 L 196 124 M164 132 L 190 132 M164 140 L 192 140" stroke={PRIMARY} strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
    {/* 装饰光点：表示智能 */}
    <circle cx="48" cy="48" r="3" fill={ACCENT} opacity="0.6" />
    <circle cx="200" cy="80" r="3" fill={SECONDARY} opacity="0.5" />
    <circle cx="192" cy="172" r="3" fill={PRIMARY} opacity="0.4" />
  </svg>
);

/** 引导插画类型联合 */
export type OnboardingType = 'create' | 'publish' | 'analyze' | 'assistant';

/** 引导插画组件映射表 */
export const onboardingMap: Record<OnboardingType, React.FC<OnboardingIllustrationProps>> = {
  create: OnboardingCreate,
  publish: OnboardingPublish,
  analyze: OnboardingAnalyze,
  assistant: OnboardingAssistant,
};
