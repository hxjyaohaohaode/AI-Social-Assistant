/**
 * 设计令牌（Design Tokens）
 * 依据《界面设计规范.md》第二章色彩系统定义
 * 所有色彩经过灰度调和，无纯硬色
 */

/** 近白色阶 5 档（禁止纯白 #FFFFFF 作为大面积背景） */
export const nearWhite = {
  warm: '#FAF9F7', // 暖米白 — 主背景
  cool: '#F7F8FA', // 冷灰白 — 次背景
  oat: '#F5F3EF', // 燕麦白 — 卡片背景
  mist: '#F2F1ED', // 雾白 — 分区背景
  cloud: '#EFEFEC', // 云白 — 悬浮背景
} as const;

/** 中性灰阶 12 档（从近白到深石墨，承载 90%+ 界面内容） */
export const neutral = {
  n00: '#FAF9F7',
  n50: '#F2F1ED',
  n100: '#E8E7E3',
  n200: '#D1D0CC',
  n300: '#B5B4B0',
  n400: '#8E8D89',
  n500: '#6B6A66',
  n600: '#525150',
  n700: '#3D3C3B',
  n800: '#2A2A2E',
  n900: '#1A1A1E', // 深石墨 — 文字色（替代纯黑）
  n950: '#111114',
} as const;

/**
 * 功能色（均经过灰度调和，禁止纯硬色）
 *
 * 两档用途约定（唯一事实源，.umirc.ts / app.tsx / global.less 均镜像本定义）：
 *   - 浅色档（success/warning/error/info）：用于底色、边框、标签底、大面积状态色块
 *   - 深色档（*Deep，WCAG AA 加深版）：用于功能色文字与图标，保证浅底对比度 ≥ 4.5:1
 */
export const functional = {
  success: '#6FAF9B', // 柔和青绿 — 浅色档（底/边框）
  successBg: 'rgba(111, 175, 155, 0.12)',
  successDeep: '#3D7A6E', // 柔和青绿加深 — 文字/图标档（WCAG AA）
  warning: '#D4A574', // 柔和琥珀 — 浅色档（底/边框）
  warningBg: 'rgba(212, 165, 116, 0.12)',
  warningDeep: '#8B6210', // 柔和琥珀加深 — 文字/图标档（WCAG AA）
  error: '#E85D5D', // 柔和珊瑚 — 浅色档（底/边框）
  errorBg: 'rgba(232, 93, 93, 0.12)',
  errorDeep: '#C73E3E', // 柔和珊瑚加深 — 文字/图标档（WCAG AA）
  info: '#5B7DB1', // 柔和靛青 — 浅色档（底/边框）
  infoBg: 'rgba(91, 125, 177, 0.12)',
} as const;

/** 主色（Accent — 全界面使用频率≤5%） */
export const accent = {
  primary: '#4A6FA5', // 靛青主色
  primaryHover: '#5B7FB5',
  primaryActive: '#3F5F8F',
  primaryBg: 'rgba(74, 111, 165, 0.08)',
} as const;

/** 不透明度阶梯（语义化分层） */
export const opacity = {
  full: 1, // 主内容层 100%
  secondary: 0.88, // 次内容层 88%
  background: 0.72, // 背景层 72%
  decoration: 0.4, // 装饰层 40%
  ghost: 0.15, // 幽灵层 15%
} as const;

/** Spring 物理动画曲线（禁止线性 ease-in-out） */
export const spring = {
  /** 轻量元素（图标、小按钮）— 高刚度低阻尼，快速回弹 */
  light: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  /** 中等元素（卡片、面板）— 中刚度中阻尼，平滑过渡 */
  medium: 'cubic-bezier(0.22, 1, 0.36, 1)',
  /** 重型元素（模态、全屏切换）— 低刚度高阻尼，缓慢减速 */
  heavy: 'cubic-bezier(0.16, 1, 0.3, 1)',
  /** 弹性回弹（状态切换动画） */
  bounce: 'cubic-bezier(0.68, -0.55, 0.265, 1.55)',
} as const;

/** 动画时长（ms） */
export const duration = {
  micro: 150, // 微交互 100-200ms
  small: 250, // 小范围过渡 200-300ms
  large: 400, // 大范围过渡 300-500ms
  decorative: 1000, // 装饰性动效 500-2000ms
} as const;

/** 阴影系统（柔和方向性阴影，模拟环境光自然投射） */
export const shadow = {
  /** 极浅阴影 — 卡片静止态 */
  card: '0 1px 3px rgba(26, 26, 30, 0.04), 0 1px 2px rgba(26, 26, 30, 0.03)',
  /** 悬浮阴影 — 卡片悬停态 */
  float: '0 4px 12px rgba(26, 26, 30, 0.06), 0 2px 6px rgba(26, 26, 30, 0.04)',
  /** 弹层阴影 — 模态/弹窗 */
  modal: '0 12px 32px rgba(26, 26, 30, 0.08), 0 4px 12px rgba(26, 26, 30, 0.06)',
  /** 纸张阴影 — 长内容卡片（暖灰调） */
  paper: '0 4px 12px rgba(120, 110, 95, 0.06)',
} as const;

/** 圆角系统 */
export const radius = {
  none: 0,
  small: 6,
  medium: 10,
  large: 16,
  xlarge: 24,
  full: 9999,
} as const;

/** 玻璃质感参数（Glass / Liquid Glass） */
export const glass = {
  blur: '16px',
  blurStrong: '24px',
  background: 'rgba(250, 249, 247, 0.72)',
  border: '1px solid rgba(255, 255, 255, 0.6)',
  boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 4px 16px rgba(26, 26, 30, 0.06)',
} as const;

/** 间距系统（8px 基准） */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  xxxl: 64,
} as const;

/** Antd ConfigProvider 令牌映射 */
export const antdToken = {
  colorPrimary: accent.primary,
  colorBgContainer: nearWhite.warm,
  colorBgLayout: nearWhite.cool,
  colorBgElevated: nearWhite.oat,
  colorBorder: neutral.n200,
  colorBorderSecondary: neutral.n100,
  colorText: neutral.n900,
  colorTextSecondary: neutral.n500,
  colorTextTertiary: neutral.n400,
  colorTextQuaternary: neutral.n300,
  colorSuccess: functional.success,
  colorWarning: functional.warning,
  colorError: functional.error,
  colorInfo: functional.info,
  borderRadius: radius.medium,
  borderRadiusLG: radius.large,
  borderRadiusSM: radius.small,
  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
} as const;

/**
 * antd 主题令牌（单一事实源 — 全局缺陷清剿任务 1）
 *
 * 使用方（两处必须引用本对象，禁止各自硬编码色值）：
 *   - .umirc.ts 的 antd.token（构建期注入）
 *   - src/app.tsx ConfigProvider theme.token（运行时）
 *
 * 功能色两档映射（与上方 functional 的两档用途约定一致）：
 *   - colorSuccess/colorWarning/colorError → *Deep 深色档：功能色文字/图标，WCAG AA 对比度
 *   - colorSuccessBg/colorSuccessBorder 等 → 浅色档：标签底色、状态边框等大面积场景
 *   - colorInfo 沿用主色（antd 默认惯例 colorInfo = colorPrimary）
 */
export const antdThemeToken = {
  ...antdToken,
  colorSuccess: functional.successDeep,
  colorSuccessBg: functional.successBg,
  colorSuccessBorder: functional.success,
  colorWarning: functional.warningDeep,
  colorWarningBg: functional.warningBg,
  colorWarningBorder: functional.warning,
  colorError: functional.errorDeep,
  colorErrorBg: functional.errorBg,
  colorErrorBorder: functional.error,
  colorInfo: accent.primary,
} as const;

/** CSS 自定义属性注入（用于 .less 文件引用） */
export const cssVariables = `
  :root {
    --color-bg-primary: ${nearWhite.warm};
    --color-bg-secondary: ${nearWhite.cool};
    --color-bg-card: ${nearWhite.oat};
    --color-bg-elevated: ${nearWhite.mist};
    --color-bg-hover: ${nearWhite.cloud};
    --color-text-primary: ${neutral.n900};
    --color-text-secondary: ${neutral.n500};
    --color-text-tertiary: ${neutral.n400};
    --color-border: ${neutral.n200};
    --color-border-subtle: ${neutral.n100};
    --color-accent: ${accent.primary};
    --color-accent-bg: ${accent.primaryBg};
    --color-success: ${functional.success};
    --color-success-bg: ${functional.successBg};
    --color-warning: ${functional.warning};
    --color-warning-bg: ${functional.warningBg};
    --color-error: ${functional.error};
    --color-error-bg: ${functional.errorBg};
    --color-info: ${functional.info};
    --color-info-bg: ${functional.infoBg};
    --shadow-card: ${shadow.card};
    --shadow-float: ${shadow.float};
    --shadow-modal: ${shadow.modal};
    --shadow-paper: ${shadow.paper};
    --radius-sm: ${radius.small}px;
    --radius-md: ${radius.medium}px;
    --radius-lg: ${radius.large}px;
    --radius-xl: ${radius.xlarge}px;
    --spring-light: ${spring.light};
    --spring-medium: ${spring.medium};
    --spring-heavy: ${spring.heavy};
    --spring-bounce: ${spring.bounce};
    --dur-micro: ${duration.micro}ms;
    --dur-small: ${duration.small}ms;
    --dur-large: ${duration.large}ms;
    --glass-blur: ${glass.blur};
    --glass-bg: ${glass.background};
    --glass-border: ${glass.border};
    --glass-shadow: ${glass.boxShadow};
  }
` as const;
