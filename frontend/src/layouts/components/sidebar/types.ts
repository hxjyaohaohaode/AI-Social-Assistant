/**
 * Sidebar 模块类型定义
 *
 * 设计意图：所有 Sidebar 子组件共享同一套类型契约，
 * 确保菜单数据结构、徽章配置、状态变更可被静态类型系统校验。
 * 严格模式：禁止 any，所有字段显式标注。
 */
import type { IconName } from '@/components/Icon';

/** 徽章语义类型 — 决定圆点与文字配色（依据规范 2.5 色彩语义系统） */
export type BadgeTone = 'error' | 'warning' | 'info' | 'success';

/**
 * 徽章数据来源类型 — 标识该徽章的实时数据由哪个后端 API 提供
 *
 * useSidebarBadges hook 根据 badgeType 调用对应 API，获取实时计数或进度，
 * 然后构造 SidebarBadge 对象传给 SidebarBadge 组件渲染。
 */
export type BadgeType =
  | 'leads-unread' // 未读线索数 → GET /leads/unread-count
  | 'matrix-status' // 账号监控异常数 → GET /matrix/accounts/status
  | 'review-pending' // 待审核内容数 → GET /review/pending-count
  | 'follow-up-stats' // 跟进任务进度 → GET /follow-up/stats
  | 'notification-unread'; // 未读通知数 → GET /notifications/unread-count

/**
 * 数字徽章配置
 * - count 为 0 时不渲染
 * - count > 99 显示 "99+"
 * - progress 形如 "2/5" 用于任务进度
 */
export interface SidebarBadge {
  /** 数字徽章计数，0 表示隐藏 */
  count?: number;
  /** 进度文本（如 "2/5"），与 count 二选一 */
  progress?: string;
  /** 语义色调，决定圆点配色 */
  tone: BadgeTone;
}

/** 二级子菜单项（直达路由） */
export interface SidebarSubItem {
  /** 路由路径，必须与 .umirc.ts 路由表一致 */
  path: string;
  /** 显示名称 */
  label: string;
  /** 图标名称（来自 Icon 组件的 iconMap） */
  icon: IconName;
  /**
   * 权限码（2026-08-22 新增）：对应 src/access.ts 导出的 access key
   * （canLogin / canAdmin / canOperate / canEdit / canAnalyze / canView），
   * 取值与 .umirc.ts 路由表 access 声明对齐；未声明视为登录即可见。
   * 菜单渲染层据此过滤（useFilteredMenu），强制拦截仍由 Umi 路由守卫执行。
   */
  access?: string;
  /** 可选数字徽章（静态配置，优先级低于 badgeType 动态获取） */
  badge?: SidebarBadge;
  /** 徽章数据来源类型，用于从后端 API 获取实时徽章数据 */
  badgeType?: BadgeType;
}

/** 一级分组（业务域） */
export interface SidebarGroupData {
  /** 分组唯一 key */
  key: string;
  /** 分组显示名称 */
  label: string;
  /** 分组图标 */
  icon: IconName;
  /** 二级子菜单列表 */
  items: SidebarSubItem[];
}

/** 折叠状态：'collapsed' | 'expanded' | 'rail'（拖拽中） */
export type SidebarCollapsedState = 'collapsed' | 'expanded';

/** 命令面板单条记录 */
export interface CommandEntry {
  /** 路由路径 */
  path: string;
  /** 显示名称 */
  label: string;
  /** 所属分组名 */
  groupLabel: string;
  /** 图标名 */
  icon: IconName;
  /** 是否为最近访问项 */
  isRecent?: boolean;
  /** 是否为收藏项 */
  isFavorite?: boolean;
}
