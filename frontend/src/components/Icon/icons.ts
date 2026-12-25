/**
 * 图标映射表入口
 *
 * 基于 lucide-react 1.24.0，统一管理项目所有 SVG 图标。
 * 命名规则：优先使用项目语义友好的名称作为 key，便于从 @ant-design/icons 迁移。
 *
 * 架构说明（拆分自原单文件 363 行）：
 * - icon-entries-core.ts：基础操作 / 导航 / 状态 / 用户 / 文件 / 通讯 / 时间 / 排序 / 可见性
 * - icon-entries-extra.ts：情感 / 媒体 / 缩放 / 设备 / 数据 / 图表 / AI / 地理 / 电商 / 布局 / 其他
 * - icons.ts：聚合两份条目，导出 iconMap 与 IconName 类型
 *
 * 注意：lucide-react 1.x 对部分图标进行了重命名，常见变更：
 *   Home → House, PlayCircle → CirclePlay, HelpCircle → CircleQuestionMark,
 *   CheckCircle2 → CircleCheckBig, Loader2 → LoaderCircle, XCircle → CircleX,
 *   AlertTriangle → TriangleAlert, BarChart3 → ChartColumnBig, LineChart → ChartLine,
 *   Filter → Funnel, MoreHorizontal → Ellipsis, Wand2 → Wand
 */
import type { LucideIcon } from 'lucide-react';
import { coreEntries } from './icon-entries-core';
import { extraEntries } from './icon-entries-extra';

/**
 * 图标名称 → Lucide 组件映射表。
 * key 为项目内统一使用的图标语义名称，value 为对应的 Lucide React 组件。
 */
export const iconMap = {
  ...coreEntries,
  ...extraEntries,
} as const satisfies Record<string, LucideIcon>;

/** 图标名称联合类型，基于 iconMap 的 key 自动推导。 */
export type IconName = keyof typeof iconMap;
