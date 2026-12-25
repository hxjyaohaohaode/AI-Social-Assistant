import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { SpriteAssistantController } from './sprite-assistant.controller';
import { SpriteAgentController } from './sprite-agent.controller';
import { PersonalityController } from './personality.controller';
import { WorkflowController } from './workflow.controller';
import { ScheduleReminderController } from './controllers/schedule-reminder.controller';
import { AuditController } from './controllers/audit.controller';
import { FeedbackLearningController } from './controllers/feedback-learning.controller';
import { SpriteAssistantConfigController } from './controllers/sprite-assistant-config.controller';
import { SpriteAssistantConfirmController } from './controllers/sprite-assistant-confirm.controller';
import { Mem0Service } from './services/mem0.service';
import { Context7Service } from './services/context7.service';
import { LangGraphService } from './services/langgraph.service';
import { GraphRagService } from './services/graphrag.service';
import { HermesService } from './services/hermes.service';
import { EvolutionService } from './services/evolution.service';
import { VideoReviewService } from './services/video-review.service';
import { MultiAgentService } from './services/multi-agent.service';
import { TrustService } from './services/trust.service';
import { ChatService } from './services/chat.service';
import { ScheduleService } from './services/schedule.service';
import { AuditService } from './services/audit.service';
import { FeedbackLearningService } from './services/feedback-learning.service';
import { CozeSearchService } from './services/coze-search.service';
import { CozeSearchConfigService } from './services/coze-search-config.service';
import { CozeSearchExecutorService } from './services/coze-search-executor.service';
import { CozeSearchParserService } from './services/coze-search-parser.service';
import { SpriteAssistantConfigService } from './services/sprite-assistant-config.service';
import { PendingExecutionService } from './services/pending-execution.service';
import { SpriteMemoryEntity } from './entities/sprite-memory.entity';
import { SpriteHistoryEntity } from './entities/sprite-history.entity';
import { SpriteEvolutionEntity } from './entities/sprite-evolution.entity';
import { SpriteWorkflowEntity } from './entities/sprite-workflow.entity';
import { SpriteScheduleEntity } from './entities/sprite-schedule.entity';
import { ScheduleReminderEntity } from './entities/schedule-reminder.entity';
import { InteractionHistoryEntity } from './entities/interaction-history.entity';
import { FeedbackRecordEntity } from './entities/feedback-record.entity';
import { PersonalityFeedbackEntity } from './entities/personality-feedback.entity';
import { CozeConfigEntity } from './entities/coze-config.entity';
import { SpriteAssistantConfigEntity } from './entities/sprite-assistant-config.entity';
import { PendingExecutionEntity } from './entities/pending-execution.entity';
import { WorkflowExecutionEntity } from './entities/workflow-execution.entity';
// TrustService per-user 持久化（2026-08-23）：复用 settings 模块的 system_settings 键值表
import { SystemSettingEntity } from '../settings/settings.entity';
import { PersonalityLearningService } from './services/personality-learning.service';
import { WorkflowOrchestratorService } from './services/workflow-orchestrator.service';
import { AiModule } from '../ai/ai.module';
import { AiTaskEntity } from '../ai/entities/ai-task.entity';
import { TopicPlannerModule } from '../topic-planner/topic-planner.module';
import { ContentModule } from '../content/content.module';
import { LeadEngineModule } from '../lead-engine/lead-engine.module';
import { AssetsModule } from '../assets/assets.module';
import { CustomerFollowupModule } from '../customer-followup/customer-followup.module';
import { PublishModule } from '../publish/publish.module';
import { AnalyticsModule } from '../analytics/analytics.module';
// Task 4.3 agent→loop：ReviewService 供 trigger_content_review 工具触发送审
import { ReviewModule } from '../review/review.module';
// Agent 工具系统 + 引擎
import { ToolRegistryService } from './tools/tool-registry.service';
import { BusinessBridgeService } from './tools/business-bridge.service';
import { QueryToolsInitializer } from './tools/query-tools.initializer';
import { QueryTools2Initializer } from './tools/query-tools-2.initializer';
import { GenerationToolsInitializer } from './tools/generation-tools.initializer';
import { TaskToolsInitializer } from './tools/task-tools.initializer';
import { TaskTools2Initializer } from './tools/task-tools-2.initializer';
import { NavigationToolsInitializer } from './tools/navigation-tools.initializer';
// Task 4.3 agent→loop：闭环工具（反馈选题/送审/发布状态/线索重评）
import { ClosedLoopToolsInitializer } from './tools/closed-loop-tools.initializer';
import { AgentOrchestratorService } from './engine/agent-orchestrator.service';
import { ConversationStateService } from './engine/conversation-state.service';
import { ToolExecutorService } from './engine/tool-executor.service';
import { IntentRouterService } from './engine/intent-router.service';

/**
 * 智能助手模块
 *
 * 设计意图：
 * - 独立于 AI 模块（避免与正在重构的 AI 模块冲突）
 * - 聚合 mem0 / context7 / langgraph / graphrag / hermes / evolution / video-review
 *   / multi-agent / trust / schedule / audit / feedback-learning 等能力
 * - 对外暴露 ChatService 与各 Service，供其他模块按需调用
 *
 * Task 27/28/29 新增：
 * - ScheduleService：自然语言解析日程 + Cron 扫描到期提醒 + AI 优化排序
 * - AuditService：交互历史记录 + 时间轴 + 自然语言查询
 * - FeedbackLearningService：点赞/点踩记录 + 偏好规则提取 + 学习进度
 *
 * 这三个服务依赖 LLMRouterService，通过 AIModelModule 导入
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([
            SpriteMemoryEntity,
            SpriteHistoryEntity,
            SpriteEvolutionEntity,
            SpriteWorkflowEntity,
            SpriteScheduleEntity,
            ScheduleReminderEntity,
            InteractionHistoryEntity,
            FeedbackRecordEntity,
            PersonalityFeedbackEntity,
            CozeConfigEntity,
            SpriteAssistantConfigEntity,
            // Task 3.5 执行态持久化：待执行队列 + 工作流执行实例（PostgreSQL 事实源）
            PendingExecutionEntity,
            WorkflowExecutionEntity,
            // 2026-08-23 TrustService per-user 持久化所需（system_settings 键值表）
            SystemSettingEntity,
            // QueryTools2Initializer 需要 AiTaskEntity 仓库查询 AI 任务历史
            AiTaskEntity,
        ]),
        // Context7Service / CozeSearchService 依赖 HttpService 调用外部 API
        HttpModule,
        // ScheduleService / AuditService 依赖 LLMRouterService
        AiModule,
        // 业务模块：供 Agent 工具真实调用业务 Service（@Optional 注入，业务不可用时降级）
        TopicPlannerModule,
        ContentModule,
        LeadEngineModule,
        AssetsModule,
        CustomerFollowupModule,
        PublishModule,
        AnalyticsModule,
        // Task 4.3 agent→loop：审核服务（闭环工具 trigger_content_review 真实送审链路）
        ReviewModule,
    ],
    controllers: [
        // 2026-08-22 路由遮蔽修复：WorkflowController 必须先于 SpriteAssistantController
        // 注册——后者含 @Get('workflow/:taskId') 参数路由，若先注册会吞掉
        // WorkflowController 的静态路由 GET /workflow/templates（实测 404）。
        // 静态路由优先注册后，Express 按序匹配即可正确命中。
        WorkflowController,
        SpriteAssistantController,
        SpriteAgentController,
        PersonalityController,
        ScheduleReminderController,
        AuditController,
        FeedbackLearningController,
        SpriteAssistantConfigController,
        SpriteAssistantConfirmController,
    ],
    providers: [
        Mem0Service,
        Context7Service,
        LangGraphService,
        GraphRagService,
        HermesService,
        EvolutionService,
        VideoReviewService,
        MultiAgentService,
        TrustService,
        ChatService,
        ScheduleService,
        AuditService,
        FeedbackLearningService,
        PersonalityLearningService,
        WorkflowOrchestratorService,
        // 迁移自原 coze 模块：多平台搜索 + 配置管理 + 连通性测试
        CozeSearchService,
        // 拆分后的子 Service：仅在模块内部使用，由 CozeSearchService 注入并委托调用
        CozeSearchConfigService,
        CozeSearchExecutorService,
        CozeSearchParserService,
        // ====== 系统助手配置 + 待执行队列 ======
        SpriteAssistantConfigService,
        PendingExecutionService,
        // ====== Agent 工具系统 ======
        ToolRegistryService,
        BusinessBridgeService,
        QueryToolsInitializer,
        QueryTools2Initializer,
        GenerationToolsInitializer,
        TaskToolsInitializer,
        TaskTools2Initializer,
        NavigationToolsInitializer,
        ClosedLoopToolsInitializer,
        // ====== Agent 编排引擎 ======
        AgentOrchestratorService,
        ConversationStateService,
        ToolExecutorService,
        IntentRouterService,
    ],
    exports: [
        Mem0Service,
        Context7Service,
        LangGraphService,
        GraphRagService,
        HermesService,
        EvolutionService,
        VideoReviewService,
        MultiAgentService,
        TrustService,
        ChatService,
        ScheduleService,
        AuditService,
        FeedbackLearningService,
        PersonalityLearningService,
        WorkflowOrchestratorService,
        // 暴露 CozeSearchService 供其他模块按需调用多平台搜索能力
        CozeSearchService,
        // 暴露系统助手配置与待执行队列，供 WebSocket 推送等场景使用
        SpriteAssistantConfigService,
        PendingExecutionService,
        // 暴露 Agent 工具系统与编排引擎，供其他模块（如 WebSocket 推送）调用
        ToolRegistryService,
        AgentOrchestratorService,
        ConversationStateService,
    ],
})
export class SpriteAssistantModule { }
