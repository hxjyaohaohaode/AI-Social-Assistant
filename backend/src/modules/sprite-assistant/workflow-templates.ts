import type { WorkflowGraph, AgentNode, WorkflowTemplateId } from './workflow-types';

/**
 * Task 24.1: 工作流模板定义
 *
 * 设计意图：
 * - 预定义三种常见工作流模板，覆盖内容创作 / 数据分析 / 客服回复场景
 * - 每个模板包含完整的节点拓扑与系统提示词
 * - 模板可被 decomposeTask 复用，也可独立执行
 *
 * 参考来源：LangGraph 多 Agent 编排理念
 * 数据截止时间：2026-07-16
 */

/** 通用系统提示词前缀 */
const BASE_PROMPT_PREFIX = '你是顺势而为智能体平台的一个子 Agent，专注于完成分配给你的子任务。';

/** 内容创作工作流：选题分析 → 内容创作 → 审核优化 */
function buildContentCreationGraph(): WorkflowGraph {
    const nodes: AgentNode[] = [
        {
            id: 'topic_analysis',
            name: '选题分析',
            role: 'analyst',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是选题分析师。
分析用户给定的主题方向，输出：
1. 目标受众画像
2. 核心痛点与兴趣点
3. 推荐的内容角度（至少 3 个）
4. 预估的热度评分（0-100）`,
            inputs: ['task'],
            outputs: ['audience', 'angles', 'hotScore'],
            nextNodeIds: ['content_creation'],
            maxRetries: 3,
            fallbackStrategy: 'simplify',
        },
        {
            id: 'content_creation',
            name: '内容创作',
            role: 'creator',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是内容创作者。
基于选题分析结果，创作完整内容：
1. 标题（含主关键词）
2. 正文（结构清晰、有数据支撑）
3. CTA 引导语
4. 推荐 3-5 个标签`,
            inputs: ['audience', 'angles'],
            outputs: ['title', 'body', 'cta', 'tags'],
            nextNodeIds: ['review_optimize'],
            maxRetries: 3,
            fallbackStrategy: 'switch_model',
        },
        {
            id: 'review_optimize',
            name: '审核优化',
            role: 'reviewer',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是审核优化师。
检查内容质量与合规性：
1. 是否包含敏感词或违规风险
2. 标题是否吸睛但不过度标题党
3. 正文逻辑是否通顺
4. 输出优化后的最终版本与修改说明`,
            inputs: ['title', 'body', 'cta', 'tags'],
            outputs: ['finalTitle', 'finalBody', 'finalCta', 'finalTags', 'reviewNotes'],
            nextNodeIds: [],
            maxRetries: 2,
            fallbackStrategy: 'skip',
        },
    ];

    return {
        id: 'tpl_content_creation',
        name: '内容创作工作流',
        nodes,
        edges: [
            { from: 'topic_analysis', to: 'content_creation' },
            { from: 'content_creation', to: 'review_optimize' },
        ],
        startNodeId: 'topic_analysis',
        endNodeId: 'review_optimize',
    };
}

/** 数据分析工作流：数据收集 → 数据分析 → 洞察生成 → 建议输出 */
function buildDataAnalysisGraph(): WorkflowGraph {
    const nodes: AgentNode[] = [
        {
            id: 'data_collection',
            name: '数据收集',
            role: 'researcher',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是数据收集 Agent。
根据分析需求，收集相关数据：
1. 明确需要哪些数据维度
2. 从可用数据源获取数据
3. 输出结构化数据摘要`,
            inputs: ['task'],
            outputs: ['dataSummary', 'dimensions'],
            nextNodeIds: ['data_analysis'],
            maxRetries: 3,
            fallbackStrategy: 'simplify',
        },
        {
            id: 'data_analysis',
            name: '数据分析',
            role: 'analyst',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是数据分析师。
对收集的数据进行统计分析：
1. 趋势分析（同比 / 环比）
2. 异常值检测
3. 相关性分析
4. 输出量化结论`,
            inputs: ['dataSummary', 'dimensions'],
            outputs: ['trends', 'anomalies', 'correlations', 'conclusions'],
            nextNodeIds: ['insight_generation'],
            maxRetries: 3,
            fallbackStrategy: 'switch_model',
        },
        {
            id: 'insight_generation',
            name: '洞察生成',
            role: 'creator',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是洞察生成 Agent。
将分析结论转化为业务洞察：
1. 关键发现（3-5 条）
2. 每条发现的影响程度评估
3. 与业务目标的关联`,
            inputs: ['trends', 'anomalies', 'conclusions'],
            outputs: ['insights', 'impactAssessment'],
            nextNodeIds: ['recommendation_output'],
            maxRetries: 2,
            fallbackStrategy: 'skip',
        },
        {
            id: 'recommendation_output',
            name: '建议输出',
            role: 'publisher',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是建议输出 Agent。
基于洞察生成可执行建议：
1. 短期行动项（1 周内）
2. 中期策略（1 个月内）
3. 长期方向（3 个月+）
4. 每项建议附优先级与预期收益`,
            inputs: ['insights', 'impactAssessment'],
            outputs: ['shortTermActions', 'midTermStrategies', 'longTermDirection'],
            nextNodeIds: [],
            maxRetries: 2,
            fallbackStrategy: 'skip',
        },
    ];

    return {
        id: 'tpl_data_analysis',
        name: '数据分析工作流',
        nodes,
        edges: [
            { from: 'data_collection', to: 'data_analysis' },
            { from: 'data_analysis', to: 'insight_generation' },
            { from: 'insight_generation', to: 'recommendation_output' },
        ],
        startNodeId: 'data_collection',
        endNodeId: 'recommendation_output',
    };
}

/** 客服回复工作流：意图识别 → 知识检索 → 回复生成 → 质量检查 */
function buildCustomerResponseGraph(): WorkflowGraph {
    const nodes: AgentNode[] = [
        {
            id: 'intent_recognition',
            name: '意图识别',
            role: 'orchestrator',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是意图识别 Agent。
分析用户消息，识别：
1. 意图类别（咨询 / 投诉 / 建议 / 其他）
2. 关键实体
3. 紧急程度（高 / 中 / 低）
4. 情感倾向`,
            inputs: ['task'],
            outputs: ['intent', 'entities', 'urgency', 'sentiment'],
            nextNodeIds: ['knowledge_retrieval'],
            maxRetries: 3,
            fallbackStrategy: 'simplify',
        },
        {
            id: 'knowledge_retrieval',
            name: '知识检索',
            role: 'researcher',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是知识检索 Agent。
基于意图与实体，检索相关知识：
1. 产品文档匹配
2. 历史相似问答
3. 输出相关知识片段列表`,
            inputs: ['intent', 'entities'],
            outputs: ['knowledgeSnippets', 'references'],
            nextNodeIds: ['response_generation'],
            maxRetries: 3,
            fallbackStrategy: 'skip',
        },
        {
            id: 'response_generation',
            name: '回复生成',
            role: 'creator',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是回复生成 Agent。
基于检索结果生成回复：
1. 语气与用户情感匹配
2. 回答准确有依据
3. 提供后续步骤建议`,
            inputs: ['intent', 'knowledgeSnippets', 'sentiment'],
            outputs: ['reply', 'followUpSteps'],
            nextNodeIds: ['quality_check'],
            maxRetries: 3,
            fallbackStrategy: 'switch_model',
        },
        {
            id: 'quality_check',
            name: '质量检查',
            role: 'checker',
            systemPrompt: `${BASE_PROMPT_PREFIX}你的角色是质量检查 Agent。
检查回复质量：
1. 是否准确回答了用户问题
2. 是否存在不当承诺
3. 是否包含敏感信息
4. 输出最终回复与检查结论`,
            inputs: ['reply', 'followUpSteps'],
            outputs: ['finalReply', 'qualityReport'],
            nextNodeIds: [],
            maxRetries: 2,
            fallbackStrategy: 'skip',
        },
    ];

    return {
        id: 'tpl_customer_response',
        name: '客服回复工作流',
        nodes,
        edges: [
            { from: 'intent_recognition', to: 'knowledge_retrieval' },
            { from: 'knowledge_retrieval', to: 'response_generation' },
            { from: 'response_generation', to: 'quality_check' },
        ],
        startNodeId: 'intent_recognition',
        endNodeId: 'quality_check',
    };
}

/** 工作流模板映射表 */
export const WORKFLOW_TEMPLATES: ReadonlyMap<WorkflowTemplateId, WorkflowGraph> = new Map([
    ['content_creation', buildContentCreationGraph()],
    ['data_analysis', buildDataAnalysisGraph()],
    ['customer_response', buildCustomerResponseGraph()],
]);

/** 根据模板 id 获取工作流图 */
export function getWorkflowTemplate(id: WorkflowTemplateId): WorkflowGraph | undefined {
    return WORKFLOW_TEMPLATES.get(id);
}

/** 列出全部模板 id */
export function listWorkflowTemplateIds(): WorkflowTemplateId[] {
    return Array.from(WORKFLOW_TEMPLATES.keys());
}
