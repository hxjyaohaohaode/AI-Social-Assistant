/**
 * 休眠状态图标（替代 👀 emoji）
 *
 * 设计意图：半闭的眼睛 + 上方睫毛，传达"观察但不活跃"的休眠语义。
 * 上眼睑明显下垂（弧顶 y=9，比正常眼睛更低），瞳孔被部分遮挡，
 * 搭配 5 根短睫毛强化"低垂/休眠"的视觉感知。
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

const DormantIcon: React.FC<IconProps> = ({ size = 24, color = 'currentColor' }) => {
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
      aria-label="休眠"
    >
      {/* 上眼睑：明显下垂（弧顶 y=9），表示眼睑低垂 */}
      <path d="M2 12 Q12 9 22 12" />
      {/* 下眼睑：平缓弧线 */}
      <path d="M2 12 Q12 15 22 12" />
      {/* 瞳孔：被上眼睑部分遮挡，传达半闭感 */}
      <circle cx="12" cy="12" r="3" />
      {/* 上方睫毛：5 根短斜线，强化低垂/休眠的视觉感知 */}
      <line x1="6" y1="10.5" x2="5" y2="8.5" />
      <line x1="9" y1="9.5" x2="8.3" y2="7.3" />
      <line x1="12" y1="9" x2="12" y2="6.8" />
      <line x1="15" y1="9.5" x2="15.7" y2="7.3" />
      <line x1="18" y1="10.5" x2="19" y2="8.5" />
    </svg>
  );
};

export default DormantIcon;
