/**
 * 生成状态图标（替代 🎓 emoji）
 *
 * 设计意图：大小双四芒星火花，传达"正在生成/创造中"的语义。
 * 四芒星（sparkle）是 AI 生成内容领域通用的"创造/闪光"符号，
 * 大火花居中表达主体生成动作，小火花点缀右上角暗示"持续迸发"。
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

const GeneratingIcon: React.FC<IconProps> = ({ size = 24, color = 'currentColor' }) => {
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
      aria-label="生成中"
    >
      {/* 大火花：四芒星主体，尖角延伸至上下左右四极 */}
      <path d="M12 2 L13.5 10.5 L22 12 L13.5 13.5 L12 22 L10.5 13.5 L2 12 L10.5 10.5 Z" />
      {/* 小火花：右上角点缀，暗示持续迸发的创造力 */}
      <path d="M19 3 L19.7 5.3 L22 6 L19.7 6.7 L19 9 L18.3 6.7 L16 6 L18.3 5.3 Z" />
    </svg>
  );
};

export default GeneratingIcon;
