/**
 * DraggableDashboard 类型定义（任务2）
 *
 * 4 维度指标 + 5 卡片类型 + 拖拽布局配置
 * 依据《界面设计规范.md》：浅色基底 + 无边框 + Spring 动画
 */
import type { ComponentType } from 'react';

/** 4 大维度（任务2.1 spec） */
export type MetricDimension = 'content' | 'platform' | 'customer' | 'ai';

/** 5 种卡片类型（任务2.3 spec） */
export type CardType =
  | 'big-number' // 大数字卡片（核心指标）
  | 'trend' // 趋势图卡片（折线图，近 7/30 天）
  | 'progress-ring' // 进度环卡片（完成率）
  | 'ranking' // 排行榜卡片（Top 5）
  | 'heatmap'; // 热力图卡片（活跃时段）

/** 单个指标项（大数字卡片数据） */
export interface MetricValue {
  /** 唯一标识 */
  key: string;
  /** 维度 */
  dimension: MetricDimension;
  /** 显示名称 */
  label: string;
  /** 当前值 */
  value: number;
  /** 同比变化（百分比，正数=增长） */
  change?: number;
  /** 单位 */
  unit?: string;
  /** 图标名称（Lucide） */
  icon?: string;
}

/** 趋势图数据点 */
export interface TrendPoint {
  date: string;
  value: number;
}

/** 排行榜条目 */
export interface RankingItem {
  id: string;
  label: string;
  value: number;
  /** 0-1 占比（用于条形宽度） */
  ratio?: number;
}

/** 热力图单元格 */
export interface HeatmapCell {
  /** 0-6（周一到周日） */
  dayOfWeek: number;
  /** 0-23（小时） */
  hour: number;
  /** 0-1 活跃度 */
  value: number;
}

/** 卡片数据载荷 — 联合类型，按 cardType 区分 */
export type CardData =
  | { cardType: 'big-number'; metrics: MetricValue[] }
  | { cardType: 'trend'; title: string; points: TrendPoint[]; color?: string }
  | { cardType: 'progress-ring'; title: string; percent: number; subtitle?: string }
  | { cardType: 'ranking'; title: string; items: RankingItem[] }
  | { cardType: 'heatmap'; title: string; cells: HeatmapCell[] };

/** react-grid-layout 单项布局 */
export interface LayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
}

/** 卡片配置 — 描述每张卡片的元数据 */
export interface CardConfig {
  /** 唯一标识（与 LayoutItem.i 对应） */
  id: string;
  /** 卡片类型 */
  cardType: CardType;
  /** 卡片标题 */
  title: string;
  /** 所属维度（用于数据获取） */
  dimension: MetricDimension;
  /** 默认布局 */
  defaultLayout: LayoutItem;
  /** 是否可调整大小（默认 true） */
  resizable?: boolean;
  /** 是否可拖动（默认 true） */
  draggable?: boolean;
}

/** 卡片组件 Props（所有卡片类型共用） */
export interface DashboardCardProps {
  config: CardConfig;
  data: CardData | null;
  loading: boolean;
}

/** 卡片组件注册表类型 */
export type CardComponentMap = Record<CardType, ComponentType<DashboardCardProps>>;

/** localStorage 持久化的布局存储结构 */
export interface PersistedLayout {
  version: number;
  layout: LayoutItem[];
  /** ISO 时间戳，记录最后保存时间 */
  updatedAt: string;
}

/** 后端 metrics 接口响应 */
export interface DashboardMetricsResponse {
  dimension: MetricDimension;
  metrics: MetricValue[];
  trends?: TrendPoint[];
  ranking?: RankingItem[];
  heatmap?: HeatmapCell[];
  progress?: { title: string; percent: number; subtitle?: string };
}
