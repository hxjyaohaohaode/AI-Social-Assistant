/**
 * 默认卡片配置 + 布局（任务2.1 / 2.2）
 *
 * 4 维度 × 5 卡片类型，共 8 张默认卡片：
 *   - 内容维度 big-number（5 指标）
 *   - 内容维度 ranking（Top5 内容）
 *   - 平台互动 big-number（6 指标）
 *   - 平台互动 trend（互动趋势）
 *   - 客户维度 big-number（5 指标）
 *   - 客户维度 progress-ring（线索转化率）
 *   - AI 使用 big-number（5 指标）
 *   - AI 使用 heatmap（活跃时段）
 *
 * 网格：12 列 × 行高 60px
 */
import type { CardConfig, LayoutItem } from './types';

/** localStorage 键名 */
export const DASHBOARD_LAYOUT_STORAGE_KEY = 'app:dashboard:draggable-layout';
/** 当前布局版本（修改默认布局时自增，触发老用户布局重置） */
export const DASHBOARD_LAYOUT_VERSION = 1;

/** 默认卡片配置（顺序即渲染顺序，可被 localStorage 覆盖） */
export const DEFAULT_CARDS: CardConfig[] = [
  // ─── 内容维度 ───
  {
    id: 'content-metrics',
    cardType: 'big-number',
    title: '内容维度',
    dimension: 'content',
    defaultLayout: { i: 'content-metrics', x: 0, y: 0, w: 6, h: 4, minW: 3, minH: 3 },
  },
  {
    id: 'content-ranking',
    cardType: 'ranking',
    title: '内容排行 Top 5',
    dimension: 'content',
    defaultLayout: { i: 'content-ranking', x: 6, y: 0, w: 6, h: 4, minW: 3, minH: 3 },
  },
  // ─── 平台互动 ───
  {
    id: 'platform-metrics',
    cardType: 'big-number',
    title: '平台互动',
    dimension: 'platform',
    defaultLayout: { i: 'platform-metrics', x: 0, y: 4, w: 6, h: 4, minW: 3, minH: 3 },
  },
  {
    id: 'platform-trend',
    cardType: 'trend',
    title: '互动趋势（近 7 天）',
    dimension: 'platform',
    defaultLayout: { i: 'platform-trend', x: 6, y: 4, w: 6, h: 4, minW: 3, minH: 3 },
  },
  // ─── 客户维度 ───
  {
    id: 'customer-metrics',
    cardType: 'big-number',
    title: '客户维度',
    dimension: 'customer',
    defaultLayout: { i: 'customer-metrics', x: 0, y: 8, w: 6, h: 4, minW: 3, minH: 3 },
  },
  {
    id: 'customer-progress',
    cardType: 'progress-ring',
    title: '线索转化率',
    dimension: 'customer',
    defaultLayout: { i: 'customer-progress', x: 6, y: 8, w: 6, h: 4, minW: 3, minH: 3 },
  },
  // ─── AI 使用维度 ───
  {
    id: 'ai-metrics',
    cardType: 'big-number',
    title: 'AI 使用维度',
    dimension: 'ai',
    defaultLayout: { i: 'ai-metrics', x: 0, y: 12, w: 6, h: 4, minW: 3, minH: 3 },
  },
  {
    id: 'ai-heatmap',
    cardType: 'heatmap',
    title: 'AI 调用活跃时段',
    dimension: 'ai',
    defaultLayout: { i: 'ai-heatmap', x: 6, y: 12, w: 6, h: 5, minW: 4, minH: 4 },
  },
];

/** 提取默认布局数组（用于 react-grid-layout） */
export const DEFAULT_LAYOUT: LayoutItem[] = DEFAULT_CARDS.map((c) => c.defaultLayout);

/**
 * 合并持久化布局与默认布局
 * - 新增的卡片（持久化布局中缺失）使用默认布局
 * - 已删除的卡片（默认配置中不存在）从持久化布局中剔除
 * - 版本不匹配时返回默认布局
 */
export function mergeLayout(
  persisted: LayoutItem[] | null,
  version: number,
): LayoutItem[] {
  if (!persisted || version !== DASHBOARD_LAYOUT_VERSION) {
    return DEFAULT_LAYOUT;
  }
  const persistedIds = new Set(persisted.map((l) => l.i));
  const defaultIds = new Set(DEFAULT_LAYOUT.map((l) => l.i));
  // 保留：在持久化和默认中都存在的卡片（以持久化的位置为准）
  const kept = persisted.filter((l) => defaultIds.has(l.i));
  // 新增：默认中有但持久化中没有的卡片
  const added = DEFAULT_LAYOUT.filter((l) => !persistedIds.has(l.i));
  return [...kept, ...added];
}
