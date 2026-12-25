import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentTaskEntity } from './agent-task.entity';
import { AGENT_TRIGGER_QUEUE } from '../../../queue/queue-names';
import { NotificationService } from '../../notification/notification.service';
import { LLMRouterService } from '../../ai/services/llm-router.service';

/**
 * 智能体任务处理器（Task 4.3 loop→agent 方向，AGENT_TRIGGER_QUEUE 消费者）
 *
 * 设计意图：
 * - 闭环事件派发的智能体任务在队列中异步执行，不占用业务主线程
 * - 三类任务执行器：
 *   1. review_reject_revision_advisor  打回修改建议（LLM 生成，失败降级确定性建议）
 *   2. publish_failure_diagnostic      发布失败诊断（确定性规则分类 + LLM 增强，失败降级）
 *   3. high_value_customer_followup    高价值客户跟进提醒（LLM 话术 + 通知提醒）
 * - LLM 调用一律"尽力而为"：失败降级确定性产出，绝不因 LLM 不可用而让任务假失败
 * - 任务终态回写 AgentTaskEntity（completed/failed + result），并经 NotificationService
 *   通知任务归属人（通知失败仅告警，不影响任务终态落库）
 *
 * 信息时效：截至 2026-08-14
 */
@Injectable()
@Processor(AGENT_TRIGGER_QUEUE)
export class AgentTriggerProcessor extends WorkerHost {
    private readonly logger = new Logger(AgentTriggerProcessor.name);

    constructor(
        @InjectRepository(AgentTaskEntity)
        private readonly taskRepo: Repository<AgentTaskEntity>,
        private readonly notificationService: NotificationService,
        @Optional() private readonly llmRouter?: LLMRouterService,
    ) {
        super();
    }

    async process(job: Job<Record<string, unknown>>): Promise<Record<string, unknown>> {
        const taskId = String(job.data.taskId ?? '');
        if (!taskId) {
            this.logger.warn(`任务 payload 缺少 taskId，跳过: jobId=${job.id}`);
            return { skipped: true };
        }
        let task: AgentTaskEntity | null = null;
        try {
            task = await this.taskRepo.findOne({ where: { id: taskId } });
            if (!task) {
                this.logger.warn(`智能体任务不存在（可能已清理）: ${taskId}`);
                return { skipped: true };
            }
            task.status = 'running';
            task = await this.taskRepo.save(task);

            const result = await this.executeByType(task);

            task.status = 'completed';
            task.result = result;
            task.errorMessage = null;
            await this.taskRepo.save(task);

            await this.notifyOwner(task, result).catch((err) => {
                this.logger.warn(`任务完成通知失败（不影响任务终态）: taskId=${taskId}, ${(err as Error).message}`);
            });
            this.logger.log(`智能体任务完成: taskId=${taskId}, type=${task.taskType}`);
            return { taskId, status: 'completed', result };
        } catch (err) {
            const message = (err as Error).message;
            this.logger.error(`智能体任务失败: taskId=${taskId}, ${message}`, (err as Error).stack);
            if (task) {
                task.status = 'failed';
                task.errorMessage = message;
                await this.taskRepo.save(task).catch(() => { /* 落库失败仅日志 */ });
            }
            // 不向队列抛错：任务失败语义已落库，避免无意义退避重放（LLM 降级已兜底）
            return { taskId, status: 'failed', error: message };
        }
    }

    // ====== 任务执行器分派 ======

    private async executeByType(task: AgentTaskEntity): Promise<Record<string, unknown>> {
        switch (task.taskType) {
            case 'review_reject_revision_advisor':
                return this.adviseRevision(task);
            case 'publish_failure_diagnostic':
                return this.diagnosePublishFailure(task);
            case 'high_value_customer_followup':
                return this.remindHighValueFollowup(task);
            default:
                throw new NotFoundException(`未知智能体任务类型: ${task.taskType}`);
        }
    }

    /** 打回修改建议：LLM 生成 3 条可执行修改指导，失败降级确定性建议 */
    private async adviseRevision(task: AgentTaskEntity): Promise<Record<string, unknown>> {
        const { contentTitle, contentId, rejectReason, stage } = task.payload as Record<string, unknown>;
        const fallback = [
            `针对驳回原因「${String(rejectReason ?? '未提供')}」逐条修订内容结构与表达`,
            '复核平台合规与品牌一致后重新提交送审',
            '参考审核意见优先处理高风险段落，避免整篇重写',
        ];
        const suggestions = await this.generateListWithLlm(
            [
                '你是内容审核助手。以下内容被审核打回，请给出 3 条可执行的修改建议（每条一行，不要编号）。',
                `标题：${String(contentTitle ?? contentId ?? '未提供')}`,
                `驳回阶段：${String(stage ?? 'first')}`,
                `驳回原因：${String(rejectReason ?? '未提供')}`,
            ].join('\n'),
            fallback,
        );
        return {
            kind: 'revision_advice',
            contentId,
            reviewId: task.payload.reviewId,
            rejectReason,
            suggestions,
            degraded: !this.llmRouter,
        };
    }

    /** 发布失败诊断：确定性规则分类错误 + LLM 增强建议，失败降级 */
    private async diagnosePublishFailure(task: AgentTaskEntity): Promise<Record<string, unknown>> {
        const { recordId, contentId, platform, errorMessage } = task.payload as Record<string, unknown>;
        const raw = String(errorMessage ?? '');
        const rules: Array<{ pattern: RegExp; diagnosis: string; actions: string[] }> = [
            {
                pattern: /(auth|token|expire|401|403|credential)/i,
                diagnosis: '平台凭证失效（OAuth token 过期或授权被收回）',
                actions: ['前往账号矩阵重新完成平台授权', '确认账号健康态恢复后重试发布'],
            },
            {
                pattern: /(rate|limit|frequen|429|throttl)/i,
                diagnosis: '平台限流（发布频率或配额超限）',
                actions: ['错峰重试（建议间隔 30 分钟以上）', '检查矩阵账号当日发布配额'],
            },
            {
                pattern: /(cookie|login|session)/i,
                diagnosis: 'Cookie 通道失效（登录态过期）',
                actions: ['重新登录该平台账号刷新 Cookie', '若持续失败改走 OAuth 主轨'],
            },
            {
                pattern: /(network|timeout|econn|dns|502|504)/i,
                diagnosis: '网络链路异常（超时或连接失败）',
                actions: ['稍后自动重试或手动触发重试', '检查代理池健康状态'],
            },
        ];
        const hit = rules.find((r) => r.pattern.test(raw));
        const fallbackDiagnosis = hit
            ? { diagnosis: hit.diagnosis, actions: hit.actions }
            : {
                diagnosis: '未匹配已知失败模式（需人工查看原始错误）',
                actions: ['查看发布记录原始 errorMessage', '若为偶发失败可直接重试一次'],
            };
        const actions = await this.generateListWithLlm(
            [
                '你是发布运维助手。发布任务多次重试后仍失败，请基于诊断结论给出 2-3 条处置建议（每条一行，不要编号）。',
                `平台：${String(platform ?? '未知')}`,
                `诊断：${fallbackDiagnosis.diagnosis}`,
                `原始错误：${raw.slice(0, 300)}`,
            ].join('\n'),
            fallbackDiagnosis.actions,
        );
        return {
            kind: 'publish_diagnosis',
            recordId,
            contentId,
            platform,
            diagnosis: fallbackDiagnosis.diagnosis,
            originalError: raw.slice(0, 500),
            actions,
            degraded: !this.llmRouter,
        };
    }

    /** 高价值客户跟进提醒：LLM 生成跟进建议与话术，失败降级模板；提醒本体为通知投递 */
    private async remindHighValueFollowup(task: AgentTaskEntity): Promise<Record<string, unknown>> {
        const { leadId, customerId, eventType, amount } = task.payload as Record<string, unknown>;
        const fallback = [
            '24 小时内完成首次转化后回访，确认交付体验并收集好评素材',
            '7 天内推送关联内容/复购权益，测试复购意向',
            '将该客户标记为高价值，纳入优先跟进队列',
        ];
        const suggestions = await this.generateListWithLlm(
            [
                '你是客户成功助手。客户刚完成正向转化事件，请给出 3 条后续跟进建议（每条一行，不要编号）。',
                `事件类型：${String(eventType ?? 'order')}`,
                `金额：${String(amount ?? 0)}`,
            ].join('\n'),
            fallback,
        );
        const suggestedDueAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        return {
            kind: 'followup_reminder',
            leadId,
            customerId,
            eventType,
            amount,
            suggestedDueAt,
            suggestions,
            degraded: !this.llmRouter,
        };
    }

    // ====== 通用能力 ======

    /** LLM 逐行建议生成；LLM 不可用/失败时降级确定性建议（不伪造 AI 结果，degraded 标注） */
    private async generateListWithLlm(prompt: string, fallback: string[]): Promise<string[]> {
        if (!this.llmRouter) return fallback;
        try {
            const { content } = await this.llmRouter.chat(prompt, { tier: 'flash', maxTokens: 512 });
            const lines = content
                .split('\n')
                .map((line) => line.replace(/^[\d\.\-、\s]+/, '').trim())
                .filter(Boolean)
                .slice(0, 5);
            return lines.length > 0 ? lines : fallback;
        } catch (err) {
            this.logger.warn(`LLM 建议生成失败，降级确定性建议: ${(err as Error).message}`);
            return fallback;
        }
    }

    /** 通知任务归属人（提醒本体；标题取任务语义，正文含建议摘要） */
    private async notifyOwner(task: AgentTaskEntity, result: Record<string, unknown>): Promise<void> {
        const suggestions = Array.isArray(result.suggestions)
            ? (result.suggestions as string[]).slice(0, 2).join('；')
            : Array.isArray(result.actions)
                ? (result.actions as string[]).slice(0, 2).join('；')
                : '';
        const titleByType: Record<string, string> = {
            review_reject_revision_advisor: '智能体打回修改建议',
            publish_failure_diagnostic: '智能体发布失败诊断',
            high_value_customer_followup: '智能体高价值客户跟进提醒',
        };
        await this.notificationService.create(
            task.ownerId,
            'agent_task',
            titleByType[task.taskType] ?? `智能体任务：${task.taskType}`,
            suggestions || `任务 ${task.id} 已完成`,
            { taskId: task.id, taskType: task.taskType, triggerEvent: task.triggerEvent, ...task.payload },
        );
    }
}