/**
 * 待命状态图标（替代 😊 emoji）
 *
 * 设计意图：友好的圆脸轮廓 + 眯眼笑弧 + 微笑嘴角 + 腮红点缀，
 * 传达"待命/欢迎"的温和情绪，友好但不夸张。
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

const StandbyIcon: React.FC<IconProps> = ({ size = 24, color = 'currentColor' }) => {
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
      aria-label="待命"
    >
      {/* 脸部轮廓 */}
      <circle cx="12" cy="12" r="9" />
      {/* 左眼：眯眼笑弧线（∪ 形） */}
      <path d="M8 10 Q9.5 11.5 11 10" />
      {/* 右眼：眯眼笑弧线（∪ 形） */}
      <path d="M13 10 Q14.5 11.5 16 10" />
      {/* 微笑嘴角：温和上扬 */}
      <path d="M8.5 14 Q12 16.5 15.5 14" />
      {/* 左腮红：短弧线点缀，增加亲和力 */}
      <path d="M6 13 Q6.5 13.6 7 13" />
      {/* 右腮红：短弧线点缀，增加亲和力 */}
      <path d="M17 13 Q17.5 13.6 18 13" />
    </svg>
  );
};

export default StandbyIcon;
