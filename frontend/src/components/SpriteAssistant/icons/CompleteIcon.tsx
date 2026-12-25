/**
 * 完成状态图标（替代 😃 emoji）
 *
 * 设计意图：满足的圆脸 + 右下角勾选徽章，双重传达"完成且满意"的语义。
 * 圆脸的眯眼笑 + 上扬嘴角表达满足情绪，勾选徽章是通用的"成功完成"符号，
 * 两者组合让"完成"状态在视觉与语义上都无可争议。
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

const CompleteIcon: React.FC<IconProps> = ({ size = 24, color = 'currentColor' }) => {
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
      aria-label="完成"
    >
      {/* 脸部轮廓：偏左上，为右下勾选徽章留出空间 */}
      <circle cx="10" cy="10" r="7" />
      {/* 左眼：眯眼笑弧线（∪ 形） */}
      <path d="M7 9 Q8 10.5 9 9" />
      {/* 右眼：眯眼笑弧线（∪ 形） */}
      <path d="M11 9 Q12 10.5 13 9" />
      {/* 笑嘴：明显上扬，表达满足 */}
      <path d="M7 12 Q10 14.8 13 12" />
      {/* 勾选徽章外圈 */}
      <circle cx="18" cy="18" r="4" />
      {/* 勾选标记：位于徽章内 */}
      <path d="M16 18 L17.5 19.5 L20.5 16.5" />
    </svg>
  );
};

export default CompleteIcon;
