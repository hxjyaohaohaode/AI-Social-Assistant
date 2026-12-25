/**
 * NotificationCenter 常量定义（从 NotificationCenter.tsx 抽离）
 *
 * 主文件 ≤300 行合规（设计规范要求）。
 * 色彩均经灰度调和，符合纯硬色禁令。
 */

/** 通知分类 */
export type NotificationCategory =
  | 'task_progress'
  | 'ai_complete'
  | 'review_result'
  | 'account_alert'
  | 'lead_reminder'
  | 'system';

export interface CategoryMeta {
  label: string;
  color: string;
}

/** 通知类型 → 显示映射 */
export const CATEGORY_MAP: Record<NotificationCategory, CategoryMeta> = {
  task_progress: { label: '任务进度', color: '#4A6FA5' },
  ai_complete: { label: 'AI完成', color: '#8B6210' },
  review_result: { label: '审核结果', color: '#3D7A6E' },
  account_alert: { label: '账号异常', color: '#C73E3E' },
  lead_reminder: { label: '线索提醒', color: '#7A5A9F' },
  system: { label: '系统通知', color: '#6B6A66' },
};

/** 由后端 type 字符串推断分类 */
export const inferCategory = (type: string): NotificationCategory => {
  if (type.includes('task') || type.includes('progress')) return 'task_progress';
  if (type.includes('ai') || type.includes('generation')) return 'ai_complete';
  if (type.includes('review')) return 'review_result';
  if (type.includes('account') || type.includes('publish')) return 'account_alert';
  if (type.includes('lead')) return 'lead_reminder';
  return 'system';
};

/** 筛选分类的联合类型（含 all / unread 两个特殊值） */
export type ActiveCategory = NotificationCategory | 'all' | 'unread';
