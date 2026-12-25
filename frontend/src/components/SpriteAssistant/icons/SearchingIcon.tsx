/**
 * 检索状态图标（替代 🔎 emoji）
 *
 * 设计意图：放大镜 + 镜片内十字准星 + 中心点，传达"精准检索"的语义。
 * 十字准星暗示"对焦/定位"，中心圆点强化"目标锁定"的视觉感知，
 * 相比单一放大镜更具信息密度。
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

const SearchingIcon: React.FC<IconProps> = ({ size = 24, color = 'currentColor' }) => {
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
      aria-label="检索中"
    >
      {/* 镜片外圈 */}
      <circle cx="10" cy="10" r="7" />
      {/* 手柄：从镜片右下延伸至右下角 */}
      <line x1="15" y1="15" x2="20" y2="20" />
      {/* 十字准星：垂直线 */}
      <line x1="10" y1="6.5" x2="10" y2="13.5" />
      {/* 十字准星：水平线 */}
      <line x1="6.5" y1="10" x2="13.5" y2="10" />
      {/* 中心目标点：强化"锁定目标"的感知 */}
      <circle cx="10" cy="10" r="1.2" />
    </svg>
  );
};

export default SearchingIcon;
