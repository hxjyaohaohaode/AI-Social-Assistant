/**
 * 品牌资产规范（Task 33 SubTask 33.1）
 *
 * 定义品牌色系、字体规范、字号阶梯与行高，作为产品视觉的唯一权威配置源。
 * 所有色彩经灰度调和，禁止纯硬色（#FFFFFF / #000000 等）。
 *
 * 与 src/theme/tokens.ts 的关系：
 *   - 本文件为品牌层规范（Brand Specification），定义品牌语义；
 *   - tokens.ts 为设计令牌层（Design Tokens），包含 WCAG 加深后的功能色变体、
 *     阴影、圆角、Spring 动画等工程化令牌。
 *   - 组件优先引用 tokens.ts 的 CSS 变量；需要品牌原始色值时引用本文件。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.1
 * 截止时间：2026-07-16
 */

/**
 * 品牌色系
 * - primary：靛青主色（品牌识别 + 核心操作，全界面使用频率 <= 5%）
 * - secondary：柔和青绿辅色（成功状态、积极趋势）
 * - accent：柔和琥珀强调色（警示、高亮、引导注意）
 */
export const brandColors = {
  primary: '#4A6FA5', // 靛青（灰度调和）
  primaryHover: '#5B7FB5',
  primaryActive: '#3F5F8F',
  primaryBg: 'rgba(74, 111, 165, 0.08)',
  secondary: '#3D7A6E', // 柔和青绿
  secondaryHover: '#4A8C7E',
  secondaryBg: 'rgba(61, 122, 110, 0.08)',
  accent: '#E8A838', // 柔和琥珀
  accentHover: '#F0B850',
  accentBg: 'rgba(232, 168, 56, 0.10)',
} as const;

/**
 * 中性色阶 10 档（从近白到深石墨，承载 90%+ 界面内容）
 * 禁止使用纯黑 #000000，最深色为深石墨 #1A1A1E。
 */
export const neutralScale = {
  n0: '#FAF9F7', // 近白暖米 — 主背景
  n1: '#F2F1ED', // 雾白 — 分区背景
  n2: '#E8E7E3', // 浅灰 — 次级边框
  n3: '#D1D0CC', // 中浅灰 — 主边框
  n4: '#B5B4B0', // 中灰 — 占位文本
  n5: '#8E8D89', // 中深灰 — 三级文本
  n6: '#6B6A66', // 深灰 — 次级文本
  n7: '#525150', // 更深灰
  n8: '#3D3C3B', // 近黑灰
  n9: '#1A1A1E', // 深石墨 — 主文本（替代纯黑）
} as const;

/**
 * 功能色（语义化，均经灰度调和）
 * - success：柔和青绿
 * - warning：柔和琥珀
 * - error：柔和珊瑚
 * - info：柔和靛青
 */
export const functionalColors = {
  success: '#5B8C5A',
  warning: '#E8A838',
  error: '#E85D5D',
  info: '#4A6FA5',
} as const;

/**
 * 字体规范
 * - main：主字体栈，系统字体优先保证原生体验
 * - numeric：数字等宽字体，用于数据看板、金额、统计数字
 */
export const fontFamily = {
  main: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
  numeric: "'SF Mono', 'Monaco', 'Consolas', monospace",
} as const;

/**
 * 字号阶梯（px）
 * 遵循模块化比例，相邻档位差异足以形成视觉层次。
 */
export const fontSize = {
  xs: 12, // 辅助文本、标签
  sm: 13, // 次要文本
  base: 14, // 正文基准
  lg: 16, // 卡片标题
  xl: 18, // 区块标题
  '2xl': 20, // 页面标题
  '3xl': 24, // 大标题
  '4xl': 30, // 英雄区标题
  '5xl': 36, // 数据大数字
} as const;

/**
 * 行高
 * - tight：紧凑（标题、数字）
 * - normal：常规（正文）
 * - relaxed：宽松（长文阅读）
 */
export const lineHeight = {
  tight: 1.2,
  normal: 1.5,
  relaxed: 1.75,
} as const;

/**
 * 品牌元数据
 */
export const brandMeta = {
  name: '顺势而为',
  fullName: '顺势而为AI矩阵',
  slogan: '智能体运营平台',
  logoPath: '/brand/logo.svg',
} as const;

/** 品牌色系联合类型（便于类型约束） */
export type BrandColorKey = keyof typeof brandColors;
export type NeutralKey = keyof typeof neutralScale;
