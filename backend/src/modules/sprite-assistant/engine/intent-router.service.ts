import { Injectable } from '@nestjs/common';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { ToolInvocation, ToolCategory } from '../tools/types';
import { AgentIntent } from './agent-orchestrator.service';

/**
 * 意图识别 + 工具选择 Helper
 *
 * 设计意图（从 AgentOrchestratorService 拆分以控制单文件行数 ≤300）：
 * - recognizeIntent: 基于关键词的意图分类（query/generate/task/navigate/analyze/clarify/chat）
 * - selectTools: 基于意图 + 消息关键词匹配工具
 *
 * 局限性：当前为规则匹配，生产环境应替换为 LLM function-calling。
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class IntentRouterService {
    constructor(private readonly registry: ToolRegistryService) { }

    /** 意图识别 */
    recognizeIntent(message: string): AgentIntent {
        const lower = message.toLowerCase();
        if (/^(\s*)(你好|hi|hello|嗨)/i.test(lower) && message.length < 20) return 'chat';
        if (/(带我|跳转|打开|去|前往).*(页面|列表|详情|设置|面板)/.test(message)) return 'navigate';
        if (/(看一?下|查一?下|查看).*(页面|界面|列表)/.test(message)) return 'navigate';
        if (/(生成|创作|写|创作一个|生成一个).*(文案|图片|视频|音频|语音|脚本|话术)/.test(message)) return 'generate';
        if (/(配音|朗读|变声)/.test(message)) return 'generate';
        if (/(创建|新建|添加|建立).*(选题|内容|任务|线索|聚类)/.test(message)) return 'task';
        if (/(发布|调度|排期|批量.*标签)/.test(message)) return 'task';
        if (/(分析|对比|趋势|统计|报表|异常)/.test(message)) return 'analyze';
        if (/(查询|查看|列出|获取|最近|今天|本周|本月).*(选题|内容|线索|任务|记录|资产|数据|看板)/.test(message)) return 'query';
        if (/(多少|几个|统计)/.test(message)) return 'query';
        return 'chat';
    }

    /** 判断是否需要多轮澄清 */
    needsClarification(message: string, intent: AgentIntent): boolean {
        if (intent === 'task' && message.length < 15) return true;
        if (intent === 'generate' && !/(?:文案|图片|视频|音频|语音|脚本|话术)/.test(message)) return true;
        return false;
    }

    /** 构造澄清问题 */
    buildClarificationQuestion(message: string, intent: AgentIntent): string {
        switch (intent) {
            case 'task':
                return '我需要更多信息才能帮你执行此操作。请问：1) 具体要创建什么（选题/内容/任务/线索）？2) 关键字段是什么（如标题、平台、目标受众）？';
            case 'generate':
                return '我可以帮你生成内容，但需要明确：1) 生成什么类型（文案/图片/视频/语音）？2) 主题或关键词是什么？3) 风格偏好（专业/轻松/幽默）？';
            default:
                return `你说的"${message.slice(0, 30)}..."我还没完全理解，能再具体描述一下吗？`;
        }
    }

    /** 基于意图 + 消息关键词选择工具（单次最多3个） */
    selectTools(intent: AgentIntent, message: string): ToolInvocation[] {
        const categoryMap: Record<AgentIntent, ToolCategory | null> = {
            query: 'query',
            generate: 'generate',
            task: 'task',
            navigate: 'navigate',
            analyze: 'query',
            clarify: null,
            chat: null,
        };
        const category = categoryMap[intent];
        if (!category) return [];

        const candidates = this.registry.listByCategory(category);
        const matched = this.matchToolsByKeyword(candidates, message);
        return matched.slice(0, 3).map((m) => ({
            toolName: m.name,
            params: this.extractParams(message),
            reasoning: `intent=${intent}, matched tool ${m.name} by keyword`,
        }));
    }

    /** 工具名/描述关键词匹配评分 */
    private matchToolsByKeyword(
        candidates: Array<{ name: string; description: string }>,
        message: string,
    ): Array<{ name: string; description: string; score: number }> {
        const matched: Array<{ name: string; description: string; score: number }> = [];
        for (const c of candidates) {
            let score = 0;
            for (const kw of this.extractKeywords(c.name)) {
                if (message.includes(kw)) score += 2;
            }
            for (const kw of this.extractKeywords(c.description).slice(0, 5)) {
                if (message.includes(kw)) score += 1;
            }
            if (score > 0) matched.push({ ...c, score });
        }
        return matched.sort((a, b) => b.score - a.score);
    }

    /** 提取中文关键词（2-4字汉字段） */
    private extractKeywords(text: string): string[] {
        const matches = text.match(/[\u4e00-\u9fa5]{2,4}/g) || [];
        return Array.from(new Set(matches));
    }

    /** 从消息中提取工具参数（极简版） */
    private extractParams(message: string): Record<string, unknown> {
        const params: Record<string, unknown> = {};
        if (/抖音/.test(message)) params.platform = 'douyin';
        else if (/小红书/.test(message)) params.platform = 'xiaohongshu';
        else if (/视频号/.test(message)) params.platform = 'wechat_channel';
        const limitMatch = message.match(/(\d+)\s*(条|个|篇)/);
        if (limitMatch) params.limit = parseInt(limitMatch[1], 10);
        const titleMatch = message.match(/标题[是为：:\s]*["""]?([^\s,，。]{2,50})/);
        if (titleMatch) params.title = titleMatch[1];
        return params;
    }
}
