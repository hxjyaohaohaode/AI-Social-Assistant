/**
 * React Bits 组件库统一导出索引
 *
 * 本文件汇总所有已迁移的 React Bits 组件，提供具名导出与默认导出两种方式。
 * 消费方使用示例：
 *
 * ```tsx
 * import { LineSidebar, TextType } from '@/components/react-bits';
 * // 或
 * import LineSidebar from '@/components/react-bits/LineSidebar/LineSidebar';
 * ```
 *
 * 设计说明：每个组件均提供默认导出与命名导出，二者指向同一实现。
 */

export { default as LineSidebar } from './LineSidebar/LineSidebar';
export { LineSidebar as LineSidebarNamed } from './LineSidebar/LineSidebar';
export type { LineSidebarProps } from './LineSidebar/LineSidebar';

export { default as TextType } from './TextType/TextType';
export { TextType as TextTypeNamed } from './TextType/TextType';
export type { TextTypeProps, VariableSpeed } from './TextType/TextType';

export { default as FallingText } from './FallingText/FallingText';
export { FallingText as FallingTextNamed } from './FallingText/FallingText';
export type { FallingTextProps, FallingTextTrigger } from './FallingText/FallingText';

export { default as ScrollReveal } from './ScrollReveal/ScrollReveal';
export { ScrollReveal as ScrollRevealNamed } from './ScrollReveal/ScrollReveal';
export type { ScrollRevealProps } from './ScrollReveal/ScrollReveal';

export { default as RotatingText } from './RotatingText/RotatingText';
export { RotatingText as RotatingTextNamed } from './RotatingText/RotatingText';
export type {
  RotatingTextProps,
  RotatingTextHandle,
  StaggerFrom,
  AnimatePresenceMode,
} from './RotatingText/RotatingText';

export { default as AnimatedList } from './AnimatedList/AnimatedList';
export { AnimatedList as AnimatedListNamed } from './AnimatedList/AnimatedList';
export type { AnimatedListProps } from './AnimatedList/AnimatedList';

export { LIGHT_THEME_TOKENS } from './types';
