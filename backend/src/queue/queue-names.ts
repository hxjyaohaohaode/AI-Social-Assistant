export const AI_GENERATION_QUEUE = 'ai-generation';
export const PUBLISH_QUEUE = 'publish';
export const COLLECTION_QUEUE = 'collection';
export const MIXCUT_QUEUE = 'mixcut';
/**
 * 发布重发队列（deep-harden-fallback-matrix Task 3.2）。
 *
 * 命名遵循本文件既有 kebab-case 约定（对齐 'ai-generation'/'collection'）。
 * 作为 PUBLISH_CHANNEL 层兜底链最后一步（矩阵通道名 republish_queue）：
 * 全部同步发布通道（oauth_api → cookie_bridge → python_spawn）失败后入队，
 * 由 PublishRetryProcessor 指数退避重试，耗尽后告警并明确 failed。
 */
export const PUBLISH_RETRY_QUEUE = 'publish-retry';
/**
 * 智能体任务触发队列（deep-harden-fallback-matrix Task 4.3 loop→agent 方向）。
 *
 * 命名遵循本文件既有 kebab-case 约定。闭环关键事件（review.rejected /
 * publish.failed / conversion.converted）经 AgentTriggerService 落任务记录后入队，
 * 由 AgentTriggerProcessor 异步执行智能体动作（LLM 建议 + 通知），
 * 禁止在业务主线程同步执行智能体逻辑。
 */
export const AGENT_TRIGGER_QUEUE = 'agent-trigger';