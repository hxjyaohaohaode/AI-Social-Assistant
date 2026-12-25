import { Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { FollowupTaskEntity } from '../entities/followup-task.entity';
import { CustomerEntity } from '../entities/customer.entity';
import { GenerateScriptDto } from '../customer-followup.dto';
import { FollowupTaskManagerService } from './followup-task-manager.service';

/**
 * AI 话术生成子服务
 *
 * 设计意图：
 *   1. 调用 LLMRouterService 生成个性化跟进话术
 *   2. 支持按任务或客户维度生成（二选一）
 *   3. 返回推荐话术 + 3 条备选话术
 *   4. 生成成功后自动写入任务的 aiScript 字段（若通过 taskId 调用）
 *
 * 信息时效：截至 2026-07-15
 */
@Injectable()
export class ScriptGenerationService {
    private readonly logger = new Logger(ScriptGenerationService.name);

    constructor(
        @InjectRepository(FollowupTaskEntity)
        private readonly taskRepo: Repository<FollowupTaskEntity>,
        @InjectRepository(CustomerEntity)
        private readonly customerRepo: Repository<CustomerEntity>,
        private readonly llmRouter: LLMRouterService,
        private readonly taskManager: FollowupTaskManagerService,
    ) { }

    /**
     * 生成跟进话术
     * 设计意图：根据 task 或 customer 拉取上下文，调用 LLM 后返回结构化结果
     * 2026-08-23 IDOR 修复：按 taskId 生成时校验任务归属（assignedTo），非本人/未被指派一律 403
     */
    async generateScript(
        dto: GenerateScriptDto,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<{
        recommended: string;
        alternatives: string[];
        taskId: string | null;
        customerId: string | null;
    }> {
        if (!dto.taskId && !dto.customerId) {
            throw new NotFoundException('生成话术需要 taskId 或 customerId 至少一项');
        }

        const context = await this.buildContext(dto, actor);
        const prompt = this.buildPrompt(context, dto);
        const { content } = await this.llmRouter.chat(prompt, {
            tier: 'pro',
            maxTokens: 1024,
            temperature: 0.7,
        });
        const parsed = this.parseScriptResult(content);

        // 若通过 taskId 调用，同步写入任务的 aiScript
        if (dto.taskId) {
            await this.taskManager.updateTaskAiScript(dto.taskId, parsed.recommended);
        }

        this.logger.log(
            `话术生成完成: taskId=${dto.taskId ?? '-'}, customerId=${dto.customerId ?? '-'}`,
        );
        return {
            recommended: parsed.recommended,
            alternatives: parsed.alternatives,
            taskId: dto.taskId ?? null,
            customerId: dto.customerId ?? null,
        };
    }

    /**
     * 构建话术生成上下文（任务 + 客户信息合并）
     */
    private async buildContext(
        dto: GenerateScriptDto,
        actor?: { id: string; roleCodes?: string[] },
    ): Promise<{
        task: FollowupTaskEntity | null;
        customer: CustomerEntity | null;
    }> {
        let task: FollowupTaskEntity | null = null;
        let customer: CustomerEntity | null = null;

        if (dto.taskId) {
            task = await this.taskRepo.findOne({ where: { id: dto.taskId } });
            if (!task) throw new NotFoundException(`跟进任务不存在: ${dto.taskId}`);
            if (actor && !actor.roleCodes?.includes('super_admin') && task.assignedTo !== actor.id) {
                throw new ForbiddenException('无权操作他人的跟进任务');
            }
            if (task.customerId) {
                customer = await this.customerRepo.findOne({ where: { id: task.customerId } });
            }
        } else if (dto.customerId) {
            customer = await this.customerRepo.findOne({ where: { id: dto.customerId } });
            if (!customer) throw new NotFoundException(`客户不存在: ${dto.customerId}`);
        }

        return { task, customer };
    }

    /**
     * 构建 LLM 提示词
     * 设计意图：将任务标题、客户阶段、来源平台等关键信息注入提示词
     */
    private buildPrompt(
        context: { task: FollowupTaskEntity | null; customer: CustomerEntity | null },
        dto: GenerateScriptDto,
    ): string {
        const styleMap: Record<string, string> = {
            professional: '专业严谨',
            friendly: '亲切温暖',
            concise: '简洁高效',
            persuasive: '说服引导',
        };
        const styleDesc = styleMap[dto.style || 'friendly'] || '亲切温暖';
        const channelLabel = dto.channel || 'private_message';

        const parts: string[] = [
            '你是一个资深的客户跟进专家。请基于以下信息，生成个性化跟进话术。',
            '',
            '【任务信息】',
        ];
        if (context.task) {
            parts.push(`- 标题：${context.task.title}`);
            if (context.task.description) parts.push(`- 描述：${context.task.description}`);
            parts.push(`- 优先级：${context.task.priority}`);
        } else {
            parts.push('- （无具体任务，按客户维度生成）');
        }
        parts.push('', '【客户信息】');
        if (context.customer) {
            parts.push(`- 名称：${context.customer.name}`);
            parts.push(`- 来源平台：${context.customer.platform}`);
            parts.push(`- 客户阶段：${context.customer.stage}`);
            if (context.customer.source) parts.push(`- 来源细分：${context.customer.source}`);
            if (context.customer.tags && context.customer.tags.length > 0) {
                parts.push(`- 标签：${context.customer.tags.join('、')}`);
            }
        } else {
            parts.push('- （无客户信息，按通用场景生成）');
        }
        if (dto.context) {
            parts.push('', '【上下文补充】', dto.context);
        }
        parts.push(
            '',
            `【要求】`,
            `1. 话术风格：${styleDesc}`,
            `2. 沟通渠道：${channelLabel}`,
            `3. 推荐话术不超过 80 字，开头要引起注意，结尾要有明确行动号召`,
            `4. 同时给出 3 条备选话术，每条不超过 60 字`,
            `5. 避免过度营销感，注重价值传递`,
            `6. 只输出 JSON，不要其他内容`,
            '',
            '【输出格式】',
            '```json',
            '{',
            '  "recommended": "推荐话术",',
            '  "alternatives": ["备选1", "备选2", "备选3"]',
            '}',
            '```',
        );
        return parts.join('\n');
    }

    /**
     * 解析 LLM 返回的话术 JSON
     * 容错：解析失败时返回默认话术，不抛错
     */
    private parseScriptResult(content: string): {
        recommended: string;
        alternatives: string[];
    } {
        try {
            const jsonStr = content
                .replace(/```json\n?/g, '')
                .replace(/```\n?/g, '')
                .trim();
            const parsed = JSON.parse(jsonStr) as { recommended?: unknown; alternatives?: unknown };
            return {
                recommended: typeof parsed.recommended === 'string' ? parsed.recommended : '',
                alternatives: Array.isArray(parsed.alternatives)
                    ? parsed.alternatives.filter((s): s is string => typeof s === 'string')
                    : [],
            };
        } catch (error) {
            this.logger.warn(
                `解析话术结果失败，返回默认值: ${(error as Error).message}`,
            );
            return {
                recommended:
                    '您好，感谢您对我们内容的关注！我们为您准备了一份专属福利，方便沟通一下吗？',
                alternatives: [],
            };
        }
    }
}
