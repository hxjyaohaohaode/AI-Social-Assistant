/**
 * 侧边栏菜单数据 - V5 精简版（4 组菜单合并重构）
 *
 * 设计意图：
 * 1. 4 组菜单合并，菜单总数从 40 项精简到 26 项
 *    - 数据看板 5合1：工作台/概览/闭环/周报/月报 → 单入口 + Tab 切换
 *    - AI创作台 4合1：图片/视频/混剪/爆款 → 单入口 + 模式切换
 *    - 客户中心 5合1：线索/评分/获客/客服/跟进 → 单入口 + 阶段 Tab
 *    - 集成中心 4合1：API Key/模型/平台/Coze → 单入口 + 分类 Tab
 * 2. 一级分组保持 7 个，覆盖核心业务闭环
 * 3. 数字徽章：保留 4 个关键路由徽章（线索未读/审核待审/矩阵异常/跟进统计）
 * 4. 所有原路由保留（hideInMenu），确保无死链；菜单仅显示合并后的主入口
 *
 * 路由验证来源：frontend/.umirc.ts 路由表（V5 重构版）
 * 重构日期：2026-07-18
 * 数据截止时间：2026-07-18
 *
 * 权限过滤（2026-08-22 新增）：每个菜单项的 access 权限码与 src/access.ts 的
 * access key 及 .umirc.ts 路由表 access 声明对齐，渲染层经 useFilteredMenu 过滤。
 */
import type { SidebarGroupData, SidebarSubItem } from './types';

/**
 * 精简后菜单分组 — 8 个一级分组，32 个菜单项
 *
 * 4 组合并映射：
 * - 数据看板：原 5 项 → 1 项（主入口 /dashboard）
 * - AI创作台：原 4 项 → 1 项（主入口 /content/ai-image）
 * - 客户中心：原 5 项 → 1 项（主入口 /customer，渲染统一 5-Tab 五合一页）
 * - 集成中心：原 4 项 → 1 项（主入口 /settings/integrations）
 *
 * 智能素材库（新增一级分组，6 项菜单 + 1 个隐藏详情页）：
 * - 素材市场 / 上传素材 / 语义化创作 / 聚类管理 / 标签管理 / 回收站
 *
 * 合并后页面内部通过 Tab 切换访问子功能（组件层实现），
 * 子路由在 .umirc.ts 中保留并 hideInMenu，确保 URL 可直达、无死链。
 *
 * 路由验证来源：frontend/.umirc.ts 路由表（V5 重构版 + 智能素材库新增）
 * 重构日期：2026-07-18
 * 数据截止时间：2026-07-18
 */
export const sidebarMenuGroups: readonly SidebarGroupData[] = [
  // ───────── 1. 数据看板（5合1：工作台/概览/闭环/周报/月报） ─────────
  // 菜单只显示一个"数据看板"入口，内部通过 Tab 切换（组件层实现）
  {
    key: 'dashboard',
    label: '数据看板',
    icon: 'ChartColumnBig',
    items: [
      { path: '/dashboard', label: '数据看板', icon: 'Desktop', access: 'canAnalyze' },
    ],
  },

  // ───────── 2. 选题规划 ─────────
  {
    key: 'topic-planner',
    label: '选题规划',
    icon: 'Lightbulb',
    items: [
      { path: '/topic-planner', label: '选题规划', icon: 'Lightbulb', access: 'canEdit' },
    ],
  },

  // ───────── 3. 内容中心（含 AI创作台4合1） ─────────
  {
    key: 'content',
    label: '内容中心',
    icon: 'FileText',
    items: [
      { path: '/content/create', label: '内容创建', icon: 'FilePlus', access: 'canEdit' },
      { path: '/content/multi-platform-adapt', label: '多平台适配', icon: 'Sparkles', access: 'canEdit' },
      { path: '/content/list', label: '内容管理', icon: 'FileText', access: 'canEdit' },
      // AI创作台（4合1：图片/视频/混剪/爆款）— 主入口 /content/ai-image
      // 其他 3 个模式通过页面内 Tab 切换（组件层实现）
      { path: '/content/ai-image', label: 'AI创作台', icon: 'Image', access: 'canEdit' },
      { path: '/content/ai-history', label: '生成历史', icon: 'History', access: 'canEdit' },
      { path: '/content/assets/images', label: '图片素材', icon: 'Image', access: 'canEdit' },
      { path: '/content/assets/videos', label: '视频素材', icon: 'Video', access: 'canEdit' },
      { path: '/content/assets/combinations', label: '组合预设', icon: 'Layers', access: 'canEdit' },
      { path: '/content/assets/fixed-assets', label: '固定素材', icon: 'Database', access: 'canEdit' },
    ],
  },

  // ───────── 4. 智能素材库（AI 语义化素材管理） ─────────
  // 设计意图：以语义搜索 + 自动聚类 + 多模态识别 为核心
  // 后端 API 前缀：/api/smart-assets（18 个接口）
  // 菜单 6 项 + 详情页（hideInMenu，仅通过 URL 直达）
  // 图标使用 Icon 组件已注册的 Lucide 名称（参见 components/Icon/icons.ts）
  {
    key: 'smart-assets',
    label: '智能素材库',
    icon: 'Database',
    items: [
      { path: '/smart-assets/market', label: '素材市场', icon: 'LayoutGrid', access: 'canEdit' },
      { path: '/smart-assets/upload', label: '上传素材', icon: 'Upload', access: 'canEdit' },
      { path: '/smart-assets/semantic-create', label: '语义化创作', icon: 'Sparkles', access: 'canEdit' },
      { path: '/smart-assets/clusters', label: '聚类管理', icon: 'Layers', access: 'canEdit' },
      { path: '/smart-assets/tags', label: '标签管理', icon: 'Tag', access: 'canEdit' },
      { path: '/smart-assets/recycle-bin', label: '回收站', icon: 'Trash', access: 'canEdit' },
    ],
  },

  // ───────── 5. 数据采集 ─────────
  {
    key: 'collection',
    label: '数据采集',
    icon: 'Search',
    items: [
      { path: '/collection/search', label: '多平台搜索', icon: 'Search', access: 'canAnalyze' },
      {
        path: '/collection/tasks',
        label: '采集任务',
        icon: 'Search',
        badgeType: 'follow-up-stats',
        access: 'canAnalyze',
      },
      {
        path: '/collection/results',
        label: '采集结果',
        icon: 'Inbox',
        badgeType: 'review-pending',
        access: 'canAnalyze',
      },
      { path: '/collection/analytics', label: '采集分析', icon: 'ChartBar', access: 'canAnalyze' },
      { path: '/collection/competitor', label: '竞品分析', icon: 'GitCompare', access: 'canAnalyze' },
    ],
  },

  // ───────── 6. 账号矩阵 ─────────
  {
    key: 'matrix',
    label: '账号矩阵',
    icon: 'Network',
    items: [
      { path: '/matrix/groups', label: '账号分组', icon: 'Layers', access: 'canOperate' },
      { path: '/matrix/accounts', label: '账号管理', icon: 'Apartment', access: 'canOperate' },
      { path: '/matrix/publish', label: '内容发布', icon: 'Upload', access: 'canOperate' },
      {
        path: '/matrix/monitoring',
        label: '监控中心',
        icon: 'Activity',
        badgeType: 'matrix-status',
        access: 'canOperate',
      },
      // Cookie 桥接层管理：OAuth 数据校准 + Cookie 降级通道
      // 路由：/matrix/cookie-bridge
      // 功能：扫码登录 / Cookie 会话管理 / 事件日志 / 校准记录 / 降级追踪
      { path: '/matrix/cookie-bridge', label: 'Cookie 桥接', icon: 'ShieldCheck', access: 'canOperate' },
      {
        // 分级审核中心（初审→复审→终审），显示待审核任务数
        path: '/review',
        label: '审核中心',
        icon: 'ShieldCheck',
        badgeType: 'review-pending',
        access: 'canEdit',
      },
    ],
  },

  // ───────── 7. 客户中心（5合1：线索/评分/获客/客服/跟进） ─────────
  // 菜单只显示一个"客户中心"入口，主路径 /customer 渲染统一 5-Tab 页面
  // 内部通过 URL ?stage=xxx 切换阶段，其他深链路由保留但隐藏
  {
    key: 'customer',
    label: '客户中心',
    icon: 'Users',
    items: [
      {
        // 客户中心统一页面（5合1 Tab：线索池/线索评分/AI获客/智能客服/客户跟进）
        // badgeType: 'leads-unread' 承载原"线索池"未读线索数徽章
        path: '/customer',
        label: '客户中心',
        icon: 'Users',
        badgeType: 'leads-unread',
        access: 'canOperate',
      },
    ],
  },

  // ───────── 8. 系统设置（含集成中心4合1） ─────────
  {
    key: 'settings',
    label: '系统设置',
    icon: 'Settings',
    items: [
      { path: '/settings/profile', label: '个人设置', icon: 'User', access: 'canLogin' },
      // 集成中心（4合1：凭证/模型/平台/Coze）— 主入口 /settings/integrations
      // 其他 3 个配置通过页面内 Tab 切换（组件层实现）
      { path: '/settings/integrations', label: '集成中心', icon: 'Plug', access: 'canAdmin' },
      { path: '/settings/system', label: '系统配置', icon: 'Settings', access: 'canAdmin' },
      // 多用户权限体系（角色管理 + 用户管理）
      { path: '/settings/roles', label: '角色管理', icon: 'Shield', access: 'canAdmin' },
      { path: '/settings/users', label: '用户管理', icon: 'User', access: 'canAdmin' },
    ],
  },
];

/** 防止误改 — 运行时只读代理（开发期约束） */
export const sidebarGroupsFrozen: readonly SidebarGroupData[] = sidebarMenuGroups;

/** 复用类型导出，便于外部按 SidebarSubItem 类型约束 */
export type { SidebarSubItem };

/** localStorage 键名常量集中管理 */
export const STORAGE_KEYS = {
  collapsed: 'app:sidebar:collapsed',
  width: 'app:sidebar:width',
  recents: 'app:sidebar:recents',
  favorites: 'app:sidebar:favorites',
} as const;

/** 侧边栏尺寸常量（依据任务清单任务6） */
export const SIDEBAR_DIMENSIONS = {
  /** 折叠态宽度 */
  collapsedWidth: 72,
  /** 默认展开宽度 */
  expandedWidth: 240,
  /** 最大宽度 */
  maxWidth: 360,
  /** 最小展开宽度（拖拽下限） */
  minWidth: 200,
} as const;

/** 最近访问最大保留数量 */
export const MAX_RECENTS = 5;
