import type { SpriteState } from './icons';

/** SpriteChat 组件对外 props */
export interface SpriteChatProps {
  isMobile: boolean;
  spriteState: SpriteState;
  onStateChange: (state: SpriteState) => void;
  onClose: () => void;
  /** 固定为 true：拖拽后强制靠右，聊天窗始终从左侧展开 */
  isOnRight: boolean;
  spritePosition: { x: number; y: number };
  /** 任务14：触发外部精灵球震动+徽章更新 */
  onPushNotification?: () => void;
}

/** 失败重试信息：canRetry 标记是否可重试，lastUserContent 缓存上一条用户消息 */
export interface RetryInfo {
  canRetry: boolean;
  lastUserContent: string;
}

/**
 * 能力类别（任务10）
 * - query    查询类：查数据/查历史/查状态/查配置
 * - create   创建类：创建文案/图片/视频/任务
 * - operate  操作类：发布/审核/分配/调整配置
 * - analyze  分析类：数据分析/趋势预测/竞品分析/效果评估
 */
export type CapabilityCategory = 'query' | 'create' | 'operate' | 'analyze';

/** 能力矩阵单项 */
export interface CapabilityItem {
  id: string;
  label: string;
  category: CapabilityCategory;
  /** 触发关键词，用于本地意图识别 */
  keywords: string[];
}

/** 意图识别结果（任务12） */
export interface IntentRecognition {
  /** 识别到的能力类别 */
  category: CapabilityCategory;
  /** 子能力标签（如"数据查询"） */
  subLabel: string;
  /** 置信度 0-1 */
  confidence: number;
  /** 是否需要澄清 */
  needsClarification: boolean;
  /** 澄清选项 */
  clarificationOptions: string[];
}

/**
 * 步骤状态（任务9 状态机可视化）
 * - done     已完成
 * - active   当前进行中（带脉冲）
 * - pending  待执行
 */
export type StepStatus = 'done' | 'active' | 'pending';

/** 状态机步骤卡片 */
export interface AssistantStep {
  id: string;
  label: string;
  status: StepStatus;
}

/**
 * 信任等级（任务15）
 * - full       完全信任：自动执行
 * - partial    部分信任：步骤卡片内待确认按钮
 * - always     每次确认：弹出确认对话框
 */
export type TrustLevel = 'full' | 'partial' | 'always';

/** 待确认操作（任务15 部分信任 / 任务22 能力路由） */
export interface PendingAction {
  actionId: string;
  /** 任务22：待确认操作来源类型
   *  - schedule  日程类待确认
   *  - capability 能力矩阵触发（携带 capability 字段）
   *  - custom    自定义待确认
   */
  type: 'schedule' | 'capability' | 'custom';
  /** 任务22：能力矩阵触发的原始能力项，type === 'capability' 时必填 */
  capability?: CapabilityItem;
  description: string;
  trustLevel: TrustLevel;
  /** 执行回调标识 */
  actionKey: string;
}

/** 用户反馈类型（任务16） */
export type FeedbackType = 'up' | 'down';

/** 反馈数据（任务16，发送到后端用于强化学习） */
export interface FeedbackPayload {
  messageId: number;
  type: FeedbackType;
  /** 点踩时的补充说明 */
  comment?: string;
  /** 用户原问题 */
  userContent: string;
  /** 助手回答 */
  assistantContent: string;
  timestamp: number;
}

/** 主动推送通知（任务14） */
export interface AssistantNotification {
  id: string;
  type: 'offline' | 'task_failed' | 'data_drop' | 'quota_low';
  title: string;
  detail: string;
  timestamp: number;
}

/** 智能提醒日程（任务19） */
export interface ScheduleReminder {
  id: string;
  /** 触发时间戳 */
  triggerAt: number;
  /** 提醒内容 */
  content: string;
  /** 原始用户指令 */
  rawCommand: string;
  /** 是否已触发 */
  fired: boolean;
}

/** 自我进化进度（任务20） */
export interface EvolutionProgress {
  /** 已学习反馈条数 */
  learnedFeedbackCount: number;
  /** 能力清单 */
  capabilities: EvolutionCapability[];
  /** 能力提升历史 */
  history: EvolutionHistoryItem[];
}

/** 单项能力进化状态 */
export interface EvolutionCapability {
  id: string;
  label: string;
  /** 熟练度 0-100 */
  proficiency: number;
}

/** 能力提升历史项 */
export interface EvolutionHistoryItem {
  id: string;
  date: number;
  description: string;
}

/** 多模态附件（任务11） */
export interface InputAttachment {
  id: string;
  type: 'image' | 'file';
  name: string;
  /** dataURL 或文件引用 */
  dataUrl?: string;
  size: number;
}

/** 消息扩展：支持步骤卡片/反馈/澄清 */
export type AssistantMessageType = 'text' | 'steps' | 'clarification' | 'intent';

/** 澄清选项（任务13） */
export interface ClarificationOption {
  id: string;
  label: string;
}

/** 历史回溯项（任务17） */
export interface HistoryEntry {
  id: string;
  timestamp: number;
  userContent: string;
  assistantContent: string;
}

// ====== Task 26: 自动审片 ======

/** 单个维度审查结果 */
export interface ReviewDimension {
  name: string;
  score: number;
  issues: string[];
  suggestions: string[];
}

/** 审片报告 */
export interface ReviewReport {
  id: string;
  assetId: string;
  contentType: 'video' | 'image';
  overallScore: number;
  platform: string;
  dimensions: ReviewDimension[];
  suggestions: string[];
  summary: string;
  createdAt: string;
}

/** 审片请求参数 */
export interface ReviewRequest {
  assetId: string;
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel' | 'bilibili';
  contentType: 'video' | 'image';
  durationSec?: number;
  width?: number;
  height?: number;
  format?: string;
  hasAudio?: boolean;
  hasSubtitle?: boolean;
  audioLevelDb?: number;
  audioNoiseLevelDb?: number;
  subtitleText?: string;
  watermarkCount?: number;
  sensitiveFrameCount?: number;
}

// ====== Task 27: 日程提醒 ======

/** 日程提醒优先级 */
export type SchedulePriority = 'high' | 'medium' | 'low';

/** 日程提醒状态 */
export type ScheduleStatus = 'pending' | 'fired' | 'completed' | 'cancelled';

/** 日程提醒项 */
export interface ScheduleReminderItem {
  id: string;
  title: string;
  description?: string;
  dueAt: string;
  notifyBefore: number;
  priority: SchedulePriority;
  status: ScheduleStatus;
  relatedTaskId?: string;
  estimatedMinutes?: number;
  createdAt: string;
}

/** 自然语言解析结果 */
export interface ParsedSchedule {
  title: string;
  dueAt: string;
  priority: SchedulePriority;
  description?: string;
  notifyBefore?: number;
}

/** 日程通知（已到期未完成） */
export interface ScheduleNotification {
  id: string;
  title: string;
  description: string;
  dueAt: string;
  priority: string;
}

/** 优化后的日程排序项 */
export interface OptimizedScheduleItem {
  reminder: ScheduleReminderItem;
  order: number;
  reason: string;
}

// ====== Task 28: 历史回溯审计 ======

/** 操作类型 */
export type ActionType = 'query' | 'create' | 'operate' | 'analyze';

/** 时间轴单条记录 */
export interface TimelineEntry {
  id: string;
  timestamp: string;
  actionType: ActionType;
  input: string;
  output: string;
  metadata: Record<string, unknown>;
  durationMs: number;
}

/** 按日期分组的时间轴 */
export interface TimelineGroup {
  date: string;
  entries: TimelineEntry[];
}

/** 自然语言搜索结果 */
export interface HistorySearchResult {
  items: TimelineEntry[];
  parsedIntent: {
    actionType?: string;
    startDate?: string;
    endDate?: string;
    keyword?: string;
  };
}

// ====== Task 29: 反馈学习 ======

/** 偏好规则 */
export interface PreferenceRule {
  id: string;
  description: string;
  confidence: number;
  source: 'length' | 'format' | 'data' | 'stepwise' | 'tone';
}

/** 学习进度 */
export interface LearningProgress {
  totalFeedback: number;
  learnedCount: number;
  likeCount: number;
  dislikeCount: number;
  preferenceRules: PreferenceRule[];
  learningCurve: Array<{ date: string; likes: number; dislikes: number }>;
  recentLearned: Array<{
    id: string;
    feedbackType: 'like' | 'dislike';
    messageContent: string;
    responseContent: string;
    createdAt: string;
  }>;
}
