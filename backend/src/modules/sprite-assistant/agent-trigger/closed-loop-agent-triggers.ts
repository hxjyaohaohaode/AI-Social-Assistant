/**
 * 闭环事件 → 智能体任务映射（Task 4.3 loop→agent 方向，配置化常量）
 *
 * 设计意图：
 * - 闭环关键事件到智能体任务的映射集中声明（单一事实源），新增触发只需在此加一行，
 *   AgentTriggerService 按表驱动，禁止在业务服务里散落 if/else 判断任务类型
 * - 挂接方式：业务服务关键路径仅调用 agentTriggerService.dispatch(event, payload)，
 *   由 dispatch 查本表决定是否建任务、建什么任务（未配置事件静默跳过）
 * - 执行方式：任务落库后经 AGENT_TRIGGER_QUEUE 异步执行（AgentTriggerProcessor），
 *   禁止在业务主线程同步执行智能体逻辑
 *
 * 映射表（事件 → 任务类型 → 挂接点）：
 * | 事件                  | 任务类型                        | 挂接点（文件）                            |
 * |-----------------------|---------------------------------|-------------------------------------------|
 * | review.rejected       | review_reject_revision_advisor  | review/review.service.ts reject()         |
 * | publish.failed        | publish_failure_diagnostic      | queue/processors/publish.processor.ts     |
 * |                       |                                 |   （账号矩阵+发布通道全链失败的末次尝试）   |
 * | conversion.converted  | high_value_customer_followup    | conversion-tracking/.../conversion-       |
 * |                       |                                 |   tracking.service.ts recordEvent(正向)   |
 *
 * 信息时效：截至 2026-08-14
 */

/** 闭环关键事件名（约定：`模块.事件`，全小写） */
export type ClosedLoopAgentEvent =
    | 'review.rejected'
    | 'publish.failed'
    | 'conversion.converted';

/** 事件 → 智能体任务的映射条目 */
export interface ClosedLoopAgentTriggerConfig {
    /** 智能体任务类型（processor 按此分派执行器） */
    taskType:
        | 'review_reject_revision_advisor'
        | 'publish_failure_diagnostic'
        | 'high_value_customer_followup';
    /** 任务标题（通知与任务记录展示用） */
    title: string;
    /** 触发来源模块标识（审计用） */
    sourceModule: string;
    /**
     * 幂等资源字段：payload 中用于构造 dedupeKey 的字段名
     * （同资源存在未决任务时跳过重复创建，防事件风暴）
     */
    dedupeField: 'reviewId' | 'recordId' | 'leadId';
}

/** 事件 → 任务映射表（代码常量，配置化单一事实源） */
export const CLOSED_LOOP_AGENT_TRIGGERS: Readonly<
    Record<ClosedLoopAgentEvent, ClosedLoopAgentTriggerConfig>
> = {
    'review.rejected': {
        taskType: 'review_reject_revision_advisor',
        title: '打回修改建议',
        sourceModule: 'review',
        dedupeField: 'reviewId',
    },
    'publish.failed': {
        taskType: 'publish_failure_diagnostic',
        title: '发布失败诊断',
        sourceModule: 'publish',
        dedupeField: 'recordId',
    },
    'conversion.converted': {
        taskType: 'high_value_customer_followup',
        title: '高价值客户跟进提醒',
        sourceModule: 'conversion-tracking',
        dedupeField: 'leadId',
    },
};

/** dispatch 入参：事件名 + 触发上下文（ownerId 必填，其余按事件语义） */
export interface ClosedLoopAgentTriggerPayload {
    /** 任务归属用户（通知投递对象；系统触发传 'system'） */
    ownerId: string;
    /** review.rejected */
    reviewId?: string;
    contentId?: string;
    contentTitle?: string;
    rejectReason?: string;
    stage?: string;
    /** publish.failed */
    recordId?: string;
    platform?: string;
    errorMessage?: string;
    /** conversion.converted */
    leadId?: string;
    customerId?: string;
    eventType?: string;
    amount?: number;
    /** 附加上下文（审计透传） */
    [key: string]: unknown;
}