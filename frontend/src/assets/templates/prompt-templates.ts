/**
 * AI Prompt 提示词模板集（Task 33 SubTask 33.4）
 *
 * 提供各业务场景的 prompt 模板，使用 {{变量名}} 占位符。
 * 调用方通过 fillTemplate() 填充变量后送入大模型。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.4
 * 截止时间：2026-07-16
 */

export interface PromptTemplate {
  /** 模板 ID */
  id: string;
  /** 模板名称 */
  name: string;
  /** 适用场景描述 */
  description: string;
  /** 模板内容（含 {{占位符}}） */
  template: string;
  /** 占位变量列表 */
  variables: PromptVariable[];
  /** 推荐模型（可选） */
  recommendedModel?: string;
}

export interface PromptVariable {
  /** 变量名（不含 {{}}） */
  name: string;
  /** 变量描述 */
  description: string;
  /** 是否必填 */
  required: boolean;
  /** 默认值（可选） */
  defaultValue?: string;
}

/**
 * 模板填充函数
 * @param template 模板字符串
 * @param vars 变量键值对
 * @returns 填充后的字符串，未提供的必填变量保留原占位符
 */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    return vars[key] !== undefined ? vars[key] : match;
  });
}

/** 选题策划 prompt 模板 */
export const topicPlanningTemplate: PromptTemplate = {
  id: 'topic-planning',
  name: '选题策划',
  description: '基于采集热点生成选题建议，包含标题、角度、平台、预期效果',
  template: `你是一位资深的短视频内容策划师。请基于以下热点信息，生成 {{count}} 个选题建议。

【热点信息】
{{hotspotData}}

【平台】{{platform}}

【要求】
1. 每个选题包含：标题、切入角度、适合平台、预期效果、参考素材
2. 标题需具备吸引力，长度 15-25 字
3. 角度需差异化，避免同质化
4. 预期效果需量化（预估播放量区间、互动率区间）

【输出格式】JSON 数组`,
  variables: [
    { name: 'count', description: '生成选题数量', required: true, defaultValue: '5' },
    { name: 'hotspotData', description: '采集到的热点信息', required: true },
    { name: 'platform', description: '目标平台（抖音/小红书/视频号等）', required: true },
  ],
  recommendedModel: 'deepseek-v4-pro',
};

/** 内容分析 prompt 模板 */
export const contentAnalysisTemplate: PromptTemplate = {
  id: 'content-analysis',
  name: '内容分析',
  description: '分析竞品内容特征，提炼可复用的创作方法论',
  template: `你是一位内容分析专家。请分析以下竞品内容数据，输出可执行的创作建议。

【竞品内容】
{{contentList}}

【分析维度】
1. 标题规律（句式、关键词、情绪点）
2. 内容结构（开头钩子、主体节奏、结尾引导）
3. 视觉风格（色调、构图、字幕样式）
4. 互动设计（引导话术、评论区运营）
5. 发布策略（时间、频率、系列化）

【输出要求】
- 每个维度给出 3 条可落地建议
- 建议需具体，避免泛泛而谈
- 标注建议的优先级（高/中/低）`,
  variables: [
    { name: 'contentList', description: '竞品内容数据（JSON 或文本）', required: true },
  ],
  recommendedModel: 'deepseek-v4-pro',
};

/** 线索评分 prompt 模板 */
export const leadScoringTemplate: PromptTemplate = {
  id: 'lead-scoring',
  name: '线索评分',
  description: '对获客线索进行 AI 评分，输出意向度、匹配度、转化概率',
  template: `你是销售线索分析专家。请对以下线索进行评分。

【线索信息】
{{leadInfo}}

【产品/服务描述】
{{productDesc}}

【评分维度】
1. 意向度（0-100）：基于咨询内容、互动频率判断
2. 匹配度（0-100）：基于用户画像与产品匹配度
3. 转化概率（0-100%）：综合意向度与匹配度的转化预测

【输出格式】JSON：
{
  "intentionScore": number,
  "matchScore": number,
  "conversionProbability": number,
  "reasoning": "评分理由",
  "suggestedAction": "建议跟进动作"
}`,
  variables: [
    { name: 'leadInfo', description: '线索信息（咨询记录、用户画像）', required: true },
    { name: 'productDesc', description: '产品/服务描述', required: true },
  ],
  recommendedModel: 'doubao-seed-2.1-pro',
};

/** 所有 prompt 模板列表 */
export const promptTemplates: PromptTemplate[] = [
  topicPlanningTemplate,
  contentAnalysisTemplate,
  leadScoringTemplate,
];

/** 按 ID 获取模板 */
export function getPromptTemplateById(id: string): PromptTemplate | undefined {
  return promptTemplates.find((t) => t.id === id);
}
