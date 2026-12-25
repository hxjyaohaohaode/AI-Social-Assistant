export const ANALYSIS_PROMPTS = {
  weeklyReport: (data: {
    totalContents: number;
    publishedContents: number;
    avgEngagement: number;
    topContents: Record<string, unknown>[];
    platformStats: Record<string, unknown>;
  }) => `你是一位社交媒体数据分析专家。请根据以下数据生成本周运营报告：

本周数据概览：
- 总内容数：${data.totalContents}
- 已发布数：${data.publishedContents}
- 平均互动率：${data.avgEngagement}%
- 平台分布：${JSON.stringify(data.platformStats)}

热门内容TOP5：
${data.topContents.map((c, i) => `${i + 1}. ${c.title} - 互动率: ${c.engagementRate}%`).join('\n')}

请生成包含以下部分的周报：
1. 本周概要（100字以内）
2. 数据分析（各平台表现、互动趋势）
3. 内容洞察（什么类型内容表现好、为什么）
4. 下周建议（3-5条具体可执行的建议）

以JSON格式返回：
{
  "summary": "本周概要",
  "dataAnalysis": "数据分析",
  "contentInsights": "内容洞察",
  "suggestions": ["建议1", "建议2", "建议3"]
}`,

  competitorAnalysis: (data: {
    competitorName: string;
    platform: string;
    contents: Record<string, unknown>[];
    metrics: Record<string, unknown>;
  }) => `你是一位竞品分析专家。请分析以下竞品数据：

竞品：${data.competitorName}
平台：${data.platform}
近期内容数量：${data.contents.length}
关键指标：${JSON.stringify(data.metrics)}

请分析：
1. 内容策略特点
2. 互动策略分析
3. 优势与不足
4. 对我们的启示

以JSON格式返回：
{
  "contentStrategy": "内容策略特点",
  "engagementStrategy": "互动策略分析",
  "strengths": ["优势1", "优势2"],
  "weaknesses": ["不足1", "不足2"],
  "takeaways": ["启示1", "启示2", "启示3"]
}`,
};
