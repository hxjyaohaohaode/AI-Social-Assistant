/**
 * 数据闭环看板相关类型定义。
 *
 * 从 closed-loop.tsx 提取，主文件 ≤300 行合规（设计规范要求）。
 */

export interface FeedbackReport {
  totalItems: number;
  platforms: Record<string, number>;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  avgEngagementRate: number;
  topContent: Array<{ contentId: string; title: string; views: number; engagementRate: number }>;
  anomalies: Array<{ contentId: string; issue: string; severity: 'low' | 'medium' | 'high' }>;
  recommendations: string[];
  /**
   * 闭环流程最后完成的阶段索引（0-5）
   * 与后端 FeedbackReport.lastStage 对齐
   */
  lastStage?: number;
}

// Deleted: StrategyWeights / OptimizationAdvice 接口（全局缺陷清剿任务 8）——
// 随"策略权重/优化建议"两个永久 disabled Tab 及其孤儿面板组件（WeightsPanel/
// AdvicesPanel）一并移除：后端无对应数据源，无假数据回填，恢复时以后端契约为准重建。
