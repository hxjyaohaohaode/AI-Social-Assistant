/**
 * 思考状态图标（替代 🧐 emoji）
 *
 * 设计意图：蹙眉圆脸 + 抿嘴 + 右上方思考气泡，传达"正在思考理解"的语义。
 * 八字眉（向中间下压）表示专注与思索，抿嘴表示尚未得出结论，
 * 思考气泡（两大两小的圆圈组合）是通用的"思考中"视觉符号。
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

const ThinkingIcon: React.FC<IconProps> = ({ size = 24, color = 'currentColor' }) => {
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
      aria-label="思考中"
    >
      {/* 思考气泡：大圆（靠近脸） */}
      <circle cx="20" cy="4.5" r="1.3" />
      {/* 思考气泡：小圆（渐远渐小） */}
      <circle cx="22.8" cy="2.2" r="0.7" />
      {/* 脸部轮廓：偏左下，为思考气泡留出空间 */}
      <circle cx="11" cy="13" r="7" />
      {/* 左眉：八字眉（左高右低，向中间下压） */}
      <path d="M6.8 10 L9.5 11" />
      {/* 右眉：八字眉（左低右高，向中间下压） */}
      <path d="M12.5 11 L15.2 10" />
      {/* 左眼：短弧线（专注凝视） */}
      <path d="M8.3 12.3 Q9 13 9.7 12.3" />
      {/* 右眼：短弧线（专注凝视） */}
      <path d="M12.3 12.3 Q13 13 13.7 12.3" />
      {/* 抿嘴：水平短线，表示思索中尚未开口 */}
      <path d="M9.5 16 L12.5 16" />
    </svg>
  );
};

export default ThinkingIcon;
