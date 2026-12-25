/**
 * 失败状态图标（替代 😭 emoji）
 *
 * 设计意图：失望的圆脸 + 右下角 X 徽章，双重传达"失败/未达成"的语义。
 * 圆脸的 X 形眼睛 + 下垂嘴角表达失望（但不悲伤），X 徽章是通用的"失败/关闭"符号，
 * 两者组合让"失败"状态清晰明确，同时保持克制不显夸张。
 *
 * 风格：Lucide/Phosphor 线条风格，stroke-width 1.5，viewBox 24x24。
 */
import React from 'react';

interface IconProps {
  /** 图标尺寸（px），默认 24 */
  size?: number;
  /** 图标颜色，默认 currentColor（继承父级 color） */
  color?: string;
}

const FailedIcon: React.FC<IconProps> = ({ size = 24, color = 'currentColor' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label="失败"
    >
      {/* 脸部轮廓：偏左上，为右下 X 徽章留出空间 */}
      <circle cx="10" cy="10" r="7" />
      {/* 左眼：X 形，表示失望/无奈 */}
      <path d="M6.8 8 L9.2 10.5" />
      <path d="M9.2 8 L6.8 10.5" />
      {/* 右眼：X 形，表示失望/无奈 */}
      <path d="M10.8 8 L13.2 10.5" />
      <path d="M13.2 8 L10.8 10.5" />
      {/* 倒微笑嘴角：下垂，表达失望（但不悲伤） */}
      <path d="M7 14 Q10 12 13 14" />
      {/* X 徽章外圈 */}
      <circle cx="18" cy="18" r="4" />
      {/* X 标记：位于徽章内 */}
      <path d="M16 16 L20 20" />
      <path d="M20 16 L16 20" />
    </svg>
  );
};

export default FailedIcon;
