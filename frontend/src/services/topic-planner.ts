import { get, post, patch, del } from './api';
import type {
  Topic,
  RecommendTopicsParams,
  CreateTopicParams,
  UpdateTopicStatusParams,
  TopicListParams,
  PaginatedTopics,
} from '@/types/closed-loop';
import type {
  ViralAnalysis,
  ViralAnalyzeParams,
  ViralGenerateParams,
  MixcutTask,
  MixcutCreateParams,
} from '@/types/mixcut';

/** 基于 AI 推荐选题 */
export function recommendTopics(data: RecommendTopicsParams) {
  return post<Topic[]>('/topics/recommend', data);
}

/** 手动创建选题 */
export function createTopic(data: CreateTopicParams) {
  return post<Topic>('/topics', data);
}

/** 查询选题列表 */
export function listTopics(params: TopicListParams) {
  return get<PaginatedTopics>('/topics', { params });
}

/** 查询选题详情 */
export function getTopic(id: string) {
  return get<Topic>(`/topics/${id}`);
}

/** 更新选题状态 */
export function updateTopicStatus(id: string, data: UpdateTopicStatusParams) {
  return patch<Topic>(`/topics/${id}/status`, data);
}

/** 删除选题 */
export function deleteTopic(id: string) {
  return del<void>(`/topics/${id}`);
}

// ============ Task 8.2: 数据洞察驱动选题 ============

/**
 * 查询数据洞察驱动的选题建议
 *
 * 对接后端 GET /api/topics/insight-based
 * 仅返回 source='data_insight' 的选题，用于选题策划页"数据驱动建议"区域
 * 支撑"数据 → 选题优化"闭环链路
 */
export function getInsightBasedTopics(params?: {
  platform?: string;
  page?: number;
  pageSize?: number;
}) {
  return get<PaginatedTopics>('/topics/insight-based', { params });
}

// ============ Task 11: AI 智能选题 ============

/**
 * Task 11.1: 基于采集热点生成选题建议
 *
 * 对接后端 POST /api/topics/generate-from-hotspots
 * 接收采集热点 ID 列表，调用 LLM 生成 5-10 个选题建议
 * 生成的选题持久化到 topic 表（source='ai_recommend'），支撑 Task 11.3 历史复用
 */
export function generateTopicsFromHotspots(data: {
  hotspotIds: string[];
  count?: number;
  platform?: string;
}) {
  return post<Topic[]>('/topics/generate-from-hotspots', data);
}

/**
 * Task 11.3: 按来源查询历史选题
 *
 * 对接后端 GET /api/topics?source=xxx
 * 用于选题策划页"历史选题"Tab 按 source 过滤展示
 */
export function listTopicsBySource(source: 'ai_recommend' | 'manual' | 'data_insight', params?: {
  platform?: string;
  page?: number;
  pageSize?: number;
}) {
  return get<PaginatedTopics>('/topics', {
    params: { source, ...params },
  });
}

// ============ Task 17.3: 数据闭环回传到选题 ============

/**
 * Task 17.3: 基于数据洞察显式创建选题
 *
 * 对接后端 POST /api/topics/from-insight
 * 供前端"数据驱动建议"卡片中的"采纳为选题"按钮显式调用
 * 包含洞察元数据，用于溯源到具体数据来源内容
 */
export function createTopicFromInsight(data: {
  title: string;
  description: string;
  platform: string;
  contentFormat?: string;
  expectedEffect?: number;
  difficulty?: number;
  differentiation?: string;
  targetAudience?: string;
  keywords?: string[];
  trafficLevel?: 'low' | 'medium' | 'high' | 'viral';
  aiReason?: string;
  insightMeta: {
    sourceContentId: string;
    sourceContentTitle?: string;
    expectedPlays?: number;
    insightReason?: string;
  };
}) {
  return post<Topic | null>('/topics/from-insight', data);
}

// ============ 爆款分析（原 viral-replicator 模块，作为选题参考工具） ============
//
// 设计意图：
//   原 services/viral-replicator.ts 已合并到本文件。
//   接口路径从 /viral-replicator/* 迁移到 /topics/viral-*，与后端 TopicPlannerController 对齐。
//   分析结果可被选题推荐（recommendTopics）通过 viralAnalysisId 引用，实现"爆款分析 → 选题生成"链路。

/**
 * 分析爆款内容结构
 *
 * 对接后端 POST /api/topics/viral-analyze
 * 接收竞品内容链接与目标平台，调用 LLM 拆解爆款结构（钩子/痛点/解决方案/CTA）与风格。
 */
export function analyzeViralContent(data: ViralAnalyzeParams) {
  return post<ViralAnalysis>('/topics/viral-analyze', data);
}

/**
 * 基于爆款分析生成变体
 *
 * 对接后端 POST /api/topics/viral-generate
 * 后端 generate 端点返回 ViralAnalysisEntity（含 variants 数组），而非裸变体数组。
 * 注意：原类型标注为 ViralVariant[] 会导致前端读 result.data 拿到对象而非数组，故保持 ViralAnalysis。
 */
export function generateViralVariants(data: ViralGenerateParams) {
  return post<ViralAnalysis>('/topics/viral-generate', data);
}

/**
 * 查询爆款分析详情
 *
 * 对接后端 GET /api/topics/viral-analyses/:id
 * 供前端展示分析报告（结构/风格/标签/变体），并支持在选题创建页关联爆款分析。
 */
export function getViralAnalysis(id: string) {
  return get<ViralAnalysis>(`/topics/viral-analyses/${id}`);
}

// ============ 智能混剪（原 mixcut 模块，作为内容创作工具） ============
//
// 设计意图：
//   原 services/mixcut.ts 已合并到本文件。
//   接口路径从 /mixcut/* 迁移到 /topics/mixcut/*，与后端 TopicPlannerController 对齐。

/**
 * 创建混剪任务
 *
 * 对接后端 POST /api/topics/mixcut/create
 * 接收素材 ID 列表、目标平台、风格、数量、时长范围等参数，创建混剪任务并入队异步处理。
 */
export function createMixcutTask(data: MixcutCreateParams) {
  return post<MixcutTask>('/topics/mixcut/create', data);
}

/**
 * 查询混剪任务状态
 *
 * 对接后端 GET /api/topics/mixcut/tasks/:id
 * 供前端轮询任务进度。completed 状态下 result 字段含生成的视频列表与分镜计划。
 */
export function getMixcutTask(id: string) {
  return get<MixcutTask>(`/topics/mixcut/tasks/${id}`);
}
