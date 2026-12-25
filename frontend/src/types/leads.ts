export type LeadPlatform = 'douyin' | 'xiaohongshu' | 'wechat_channel' | 'other';
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'converted' | 'lost';
export type LeadIntentLevel = 'high' | 'medium' | 'low' | 'unknown';

/**
 * Task 19.1：线索来源类型（与后端 LeadEntity.sourceType 字段对齐）。
 * - comment：评论咨询
 * - direct_message：私信（替代旧 'dm'）
 * - follow：关注行为
 * - form：表单提交
 * - profile：主页浏览
 */
export type LeadSourceType = 'comment' | 'direct_message' | 'follow' | 'form' | 'profile';

export interface Lead {
  id: string;
  source: string;
  platform: LeadPlatform;
  /** Task 19.1：线索来源类型（结构化字段，与 source 互补） */
  sourceType?: LeadSourceType;
  /** 后端 contact_info 列为 string 类型（可能存储 JSON 字符串） */
  contactInfo?: string;
  content: string;
  score: number;
  intent: LeadIntentLevel;
  assignedTo?: string;
  /** Task 19.3：归属销售人员用户 ID（与 assignedTo 互补，明确指向 users 表） */
  userId?: string;
  status: LeadStatus;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface LeadListParams {
  page?: number;
  pageSize?: number;
  platform?: LeadPlatform;
  status?: LeadStatus;
  intent?: LeadIntentLevel;
  scoreMin?: number;
  scoreMax?: number;
}

export interface LeadDetail extends Lead {
  /** 互动记录（后端目前无独立实体，可能为空数组） */
  interactions?: LeadInteraction[];
}

export interface LeadInteraction {
  id: string;
  leadId: string;
  type: 'comment' | 'dm' | 'like' | 'follow';
  content: string;
  createdAt: string;
}

/**
 * Task 19.1：线索采集请求与响应。
 * 调用 POST /leads/collect，由后端 LeadCollectionService.collectLeadsFromPlatform 处理。
 * 字段与后端 lead-collection.service.ts 中 LeadCollectFilter/LeadCollectResult 严格对齐。
 */
export interface LeadCollectFilter {
  /** 起始时间（含） */
  startTime?: string;
  /** 截止时间（含） */
  endTime?: string;
  /** 来源类型过滤 */
  sourceTypes?: LeadSourceType[];
  /** 关键词过滤（线索内容包含） */
  keyword?: string;
  /** 单次采集上限 */
  limit?: number;
}

export interface LeadCollectInteraction {
  platformUserId: string;
  contentId?: string;
  sourceType: LeadSourceType;
  content: string;
  contactInfo?: Record<string, string>;
}

export interface LeadCollectResult {
  platform: string;
  collected: number;
  skipped: number;
  leadIds: string[];
}

/**
 * Task 19.2：AI 多维评分结果。
 * 评分维度：意向度 / 匹配度 / 转化概率（与后端 scoreLead 返回字段对齐）。
 */
export interface LeadMultiDimScore {
  leadId: string;
  intentScore: number;
  matchScore: number;
  conversionProbability: number;
  reasoning: string;
}

export interface LeadBatchScoreResult {
  total: number;
  scored: number;
  failed: number;
}

/**
 * Task 19.3：自动分配结果。
 * 字段与后端 LeadCollectionService.LeadAssignResult 严格对齐。
 */
export interface LeadAssignResult {
  leadId: string;
  assignedTo: string;
  reason: string;
}

/**
 * Task 19.3：线索统计（用于看板）。
 * 字段与后端 LeadCollectionService.LeadStatistics 严格对齐。
 */
export interface LeadStatistics {
  total: number;
  byStatus: Array<{ status: string; count: number }>;
  bySource: Array<{ source: string; count: number }>;
  bySourceType: Array<{ sourceType: string; count: number }>;
  byAssignee: Array<{ assignedTo: string; count: number }>;
}
