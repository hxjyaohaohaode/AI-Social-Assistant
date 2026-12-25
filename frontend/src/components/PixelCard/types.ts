/**
 * PixelCard 类型定义与变体配置
 *
 * 设计规范引用：
 * - 2.1 浅色基底：所有色彩经过灰度调和（rgba 形式带透明度）
 * - 2.5 色彩语义系统：default/blue/yellow/pink 四种变体对应不同语义
 */

/** 色彩变体标识 */
export type PixelCardVariant = 'default' | 'blue' | 'yellow' | 'pink';

/** PixelCard 组件 Props */
export interface PixelCardProps {
    /** 色彩变体，默认 'default' */
    variant?: PixelCardVariant;
    /** 像素网格间距（px） */
    gap?: number;
    /** 动画速度（数值越低越慢） */
    speed?: number;
    /** 逗号分隔的颜色列表 */
    colors?: string;
    /** 是否禁止 focus 触发动画 */
    noFocus?: boolean;
    /** 额外类名 */
    className?: string;
    /** 内联样式 */
    style?: React.CSSProperties;
    /** 卡片内容 */
    children?: React.ReactNode;
}

/** 变体配置内部结构 */
export interface VariantConfig {
    activeColor: string | null;
    gap: number;
    speed: number;
    colors: string;
    noFocus: boolean;
}

/**
 * 预设变体配置表
 *
 * 每个变体定义了 gap/speed/colors/noFocus 的默认值，
 * 用户传入的 prop 会覆盖变体默认值。
 */
export const VARIANTS: Record<PixelCardVariant, VariantConfig> = {
    default: {
        activeColor: null,
        gap: 5,
        speed: 35,
        colors: '#F5F3EF,#E8E7E3,#D1D0CC',
        noFocus: false,
    },
    blue: {
        activeColor: 'rgba(74, 111, 165, 0.15)',
        gap: 10,
        speed: 25,
        colors: 'rgba(74,111,165,0.12),rgba(74,111,165,0.25),#4A6FA5',
        noFocus: false,
    },
    yellow: {
        activeColor: 'rgba(139, 98, 16, 0.15)',
        gap: 3,
        speed: 20,
        colors: 'rgba(139,98,16,0.12),rgba(139,98,16,0.25),#8B6210',
        noFocus: false,
    },
    pink: {
        activeColor: 'rgba(199, 62, 62, 0.15)',
        gap: 6,
        speed: 80,
        colors: 'rgba(199,62,62,0.12),rgba(199,62,62,0.25),#C73E3E',
        noFocus: true,
    },
};
