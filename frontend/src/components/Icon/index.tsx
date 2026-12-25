/**
 * 统一 Icon 组件
 *
 * 基于 lucide-react 1.24.0 封装，作为项目唯一的 SVG 图标入口。
 * 设计意图：
 *   1. 统一图标视觉语言（线宽、圆角、风格），避免 Antd Outlined 与 Lucide 混用；
 *   2. 提供语义友好的 name 别名，降低从 @ant-design/icons 迁移成本；
 *   3. 内建 loading 旋转动画与 fill 填充模式，覆盖常见业务场景；
 *   4. 完整的无障碍支持（aria-label / aria-hidden / prefers-reduced-motion）。
 *
 * 使用示例：
 *   <Icon name="Send" />
 *   <Icon name="Loading" size={20} />
 *   <Icon name="Star" fill color="#fadb14" />
 *   <Icon name="Robot" size={24} color="var(--accent-blue)" />
 *
 * 完整图标名列表与 Antd 迁移对照表见 ./README.md。
 */
import React from 'react';
import { iconMap, type IconName } from './icons';
import './index.less';

// 重新导出，便于外部按需引用类型与映射表
export type { IconName } from './icons';
export { iconMap } from './icons';

export interface IconProps {
  /** 图标名称（见 ./README.md 完整列表） */
  name: IconName;
  /** 图标尺寸（px），默认 18 */
  size?: number;
  /** 图标颜色，支持 CSS 颜色值与 CSS 变量，不传则继承 currentColor */
  color?: string;
  /** 描边宽度，默认 2，与 Lucide 官方一致 */
  strokeWidth?: number;
  /** 自定义类名 */
  className?: string;
  /** 自定义内联样式 */
  style?: React.CSSProperties;
  /** 点击回调 */
  onClick?: () => void;
  /**
   * 是否填充图标（用于替代 Antd 的 Filled 图标，如 StarFilled、HeartFilled）。
   * 开启后 fill="currentColor"，常配合 color 属性使用。
   */
  fill?: boolean;
  /**
   * 是否旋转（loading 动画）。
   * name 为 'Loading' 时自动启用，无需手动设置。
   */
  spin?: boolean;
  /**
   * 无障碍标签。
   * 提供时设置 aria-label 与 role="img"；不提供时设置 aria-hidden="true"（装饰性图标）。
   */
  title?: string;
}

/**
 * 统一 Icon 组件
 *
 * 用法：
 *   <Icon name="Plus" />
 *   <Icon name="Loading" />  // 自动旋转
 *   <Icon name="Star" fill />  // 填充星星
 */
const Icon: React.FC<IconProps> = ({
  name,
  size = 18,
  color,
  strokeWidth = 2,
  className,
  style,
  onClick,
  fill = false,
  spin = false,
  title,
}) => {
  const LucideIcon = iconMap[name];
  // 未知图标名静默返回 null，避免运行时崩溃
  if (!LucideIcon) {
    return null;
  }

  // Loading 图标自动启用旋转动画
  const shouldSpin = spin || name === 'Loading';
  const mergedClassName = shouldSpin
    ? `icon-spin${className ? ` ${className}` : ''}`
    : className;

  return (
    <LucideIcon
      size={size}
      color={color}
      strokeWidth={strokeWidth}
      className={mergedClassName || undefined}
      style={style}
      onClick={onClick}
      fill={fill ? 'currentColor' : 'none'}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      role={title ? 'img' : undefined}
    />
  );
};

export default Icon;
