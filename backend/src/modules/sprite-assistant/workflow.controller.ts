import {
    Controller,
    Get,
    Post,
    Param,
    Body,
    Logger,
    NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { WorkflowOrchestratorService } from './services/workflow-orchestrator.service';
import type { WorkflowGraph, FallbackStrategy, WorkflowTemplateId } from './workflow-types';
import { getWorkflowTemplate, listWorkflowTemplateIds } from './workflow-templates';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * Task 24.4: 工作流控制器
 *
 * 端点设计：
 * - POST /sprite-assistant/workflow/execute              执行工作流
 * - GET  /sprite-assistant/workflow/executions/:id        获取执行实例
 * - POST /sprite-assistant/workflow/executions/:id/retry/:nodeId  重试节点
 * - POST /sprite-assistant/workflow/executions/:id/fallback/:nodeId  回退节点
 * - POST /sprite-assistant/workflow/decompose             任务分解
 * - GET  /sprite-assistant/workflow/templates             列出模板
 *
 * 设计意图：
 * - 与主控制器分离，保持单一职责
 * - 支持"先分解 → 确认 → 执行"的可控流程
 * - 所有权校验（C-02）：execute 记录 owner = 当前用户；get/retry/fallback
 *   传入 actorId，服务层原子校验 owner === actorId，不匹配或不存在统一 404
 */
@ApiTags('智能助手-工作流')
@ApiBearerAuth()
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant/workflow')
export class WorkflowController {
    private readonly logger = new Logger(WorkflowController.name);

    constructor(
        private readonly orchestratorService: WorkflowOrchestratorService,
    ) { }

    @Post('execute')
    @ApiOperation({ summary: '执行工作流（传入图定义或模板 id）' })
    async execute(
        @Body() body: { graph?: WorkflowGraph; templateId?: WorkflowTemplateId; input: string },
        @CurrentUser() user: { id: string },
    ) {
        const graph = body.graph ?? (body.templateId ? getWorkflowTemplate(body.templateId) : undefined);
        if (!graph) {
            throw new NotFoundException('未提供工作流图定义或模板 id');
        }
        this.logger.log(`执行工作流: userId=${user.id} graph=${graph.id} input=${body.input.slice(0, 60)}`);
        return this.orchestratorService.executeWorkflow(graph, body.input, user.id);
    }

    @Get('executions/:id')
    @ApiOperation({ summary: '获取工作流执行实例状态' })
    async getExecution(
        @Param('id') id: string,
        @CurrentUser() user: { id: string },
    ) {
        return this.orchestratorService.getExecution(id, user.id);
    }

    @Post('executions/:id/retry/:nodeId')
    @ApiOperation({ summary: '重试工作流中的指定节点' })
    async retryNode(
        @Param('id') id: string,
        @Param('nodeId') nodeId: string,
        @CurrentUser() user: { id: string },
    ) {
        this.logger.log(`重试节点: executionId=${id} nodeId=${nodeId} actorId=${user.id}`);
        return this.orchestratorService.retryNode(id, nodeId, user.id);
    }

    @Post('executions/:id/fallback/:nodeId')
    @ApiOperation({ summary: '对失败节点应用回退策略' })
    async fallbackNode(
        @Param('id') id: string,
        @Param('nodeId') nodeId: string,
        @Body() body: { strategy: FallbackStrategy },
        @CurrentUser() user: { id: string },
    ) {
        this.logger.log(`节点回退: executionId=${id} nodeId=${nodeId} strategy=${body.strategy} actorId=${user.id}`);
        return this.orchestratorService.fallbackNode(id, nodeId, body.strategy, user.id);
    }

    @Post('decompose')
    @ApiOperation({ summary: '任务分解为多节点工作流' })
    async decompose(@Body() body: { task: string }) {
        return this.orchestratorService.decomposeTask(body.task);
    }

    @Get('templates')
    @ApiOperation({ summary: '列出可用工作流模板' })
    async listTemplates() {
        return { templates: listWorkflowTemplateIds() };
    }
}
