/**
 * 模型配置中心控制器
 *
 * 设计意图：
 *   提供模型提供商配置、路由策略、故障切换、成本看板、配额管理、
 *   调用日志查询、模型测试场等 RESTful API 端点。
 *
 *   端点概览（17 个）：
 *   - Providers CRUD: GET/POST/PUT/DELETE /providers
 *   - 入库前连接测试: POST /providers/test（验证未入库配置）
 *   - 已入库连接测试: POST /providers/:id/test
 *   - 路由策略: GET/PUT /route
 *   - 故障切换: GET/PUT /failover
 *   - 成本看板: GET /cost/dashboard
 *   - 调用日志: GET /cost/logs
 *   - 配额管理: GET/POST/PUT/DELETE /quota
 *   - 模型测试场: POST /test
 *
 * 信息时效：截至 2026-07-15
 */
import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Param,
    Body,
    Query,
    UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { ModelRouteService } from './services/model-route.service';
import { ModelFailoverService } from './services/model-failover.service';
import { CostDashboardService } from './services/cost-dashboard.service';
import { QuotaService } from './services/quota.service';
import { CallLogService } from './services/call-log.service';
import { ModelTestService } from './services/model-test.service';
import {
    CreateModelProviderDto,
    UpdateModelProviderDto,
    UpdateRouteRuleDto,
    CreateQuotaDto,
    UpdateQuotaDto,
    ModelTestDto,
    DateRangeQuery,
    UpdateFailoverConfigDto,
    TestConnectionByConfigDto,
} from './dto/model-config.dto';

@ApiTags('模型配置中心')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('operation:manage_models')
@Controller('model-config')
export class ModelConfigController {
    constructor(
        private readonly modelRouteService: ModelRouteService,
        private readonly modelFailoverService: ModelFailoverService,
        private readonly costDashboardService: CostDashboardService,
        private readonly quotaService: QuotaService,
        private readonly callLogService: CallLogService,
        private readonly modelTestService: ModelTestService,
    ) { }

    // ===== Provider 配置管理 =====

    @Get('providers')
    @ApiOperation({ summary: '获取所有模型提供商配置' })
    async getProviders() {
        return this.modelRouteService.findAll();
    }

    @Post('providers')
    @ApiOperation({ summary: '创建模型提供商配置' })
    async createProvider(@Body() dto: CreateModelProviderDto) {
        return this.modelRouteService.create(dto);
    }

    @Put('providers/:id')
    @ApiOperation({ summary: '更新模型提供商配置' })
    async updateProvider(@Param('id') id: string, @Body() dto: UpdateModelProviderDto) {
        return this.modelRouteService.update(id, dto);
    }

    @Delete('providers/:id')
    @ApiOperation({ summary: '删除模型提供商配置' })
    async deleteProvider(@Param('id') id: string) {
        await this.modelRouteService.delete(id);
        return { success: true };
    }

    @Post('providers/test')
    @ApiOperation({ summary: '入库前连接测试：验证未入库的 Provider 配置（baseUrl + apiKey + modelName）' })
    async testConnectionByConfig(@Body() dto: TestConnectionByConfigDto) {
        return this.modelTestService.testConnectionByConfig(dto);
    }

    @Post('providers/:id/test')
    @ApiOperation({ summary: '测试模型提供商连接' })
    async testConnection(@Param('id') id: string) {
        return this.modelTestService.testConnection(id);
    }

    // ===== 路由策略管理 =====

    @Get('route')
    @ApiOperation({ summary: '获取按策略排序的Provider列表' })
    async getRoute(
        @Query('taskType') taskType?: string,
        @Query('strategy') strategy?: string,
    ) {
        return this.modelRouteService.getOrderedProviders(taskType, strategy);
    }

    @Put('route')
    @ApiOperation({ summary: '更新路由策略' })
    async updateRoute(@Body() dto: UpdateRouteRuleDto) {
        return this.modelRouteService.updateRouteRule(dto);
    }

    // ===== 故障切换管理 =====

    @Get('failover')
    @ApiOperation({ summary: '获取所有Provider的健康状态' })
    async getFailover() {
        return this.modelFailoverService.getAllHealth();
    }

    @Put('failover')
    @ApiOperation({ summary: '更新故障切换配置' })
    async updateFailover(@Body() dto: UpdateFailoverConfigDto) {
        this.modelFailoverService.updateConfig(dto.providerKey, {
            enabled: dto.enabled,
            failureThreshold: dto.failureThreshold,
            cooldownPeriod: dto.cooldownPeriod,
        });
        return { success: true };
    }

    // ===== 成本看板 =====

    @Get('cost/dashboard')
    @ApiOperation({ summary: '获取成本看板总览' })
    async getCostDashboard(@Query() query: DateRangeQuery) {
        const { startDate, endDate } = this.parseDateRange(query);
        return this.costDashboardService.getDashboard(startDate, endDate);
    }

    @Get('cost/by-model')
    @ApiOperation({ summary: '按模型分解成本' })
    async getCostByModel(@Query() query: DateRangeQuery) {
        const { startDate, endDate } = this.parseDateRange(query);
        return this.costDashboardService.getCostByModel(startDate, endDate);
    }

    @Get('cost/by-task')
    @ApiOperation({ summary: '按任务类型分解成本' })
    async getCostByTask(@Query() query: DateRangeQuery) {
        const { startDate, endDate } = this.parseDateRange(query);
        return this.costDashboardService.getCostByTaskType(startDate, endDate);
    }

    @Get('cost/daily')
    @ApiOperation({ summary: '获取每日成本趋势' })
    async getDailyCost(@Query() query: DateRangeQuery) {
        const { startDate, endDate } = this.parseDateRange(query);
        return this.costDashboardService.getDailyCost(startDate, endDate);
    }

    // ===== 调用日志 =====

    @Get('cost/logs')
    @ApiOperation({ summary: '查询模型调用日志' })
    async getLogs(@Query() query: DateRangeQuery) {
        const { startDate, endDate } = this.parseDateRange(query);
        return this.callLogService.findWithFilters({
            startDate,
            endDate,
            provider: query.provider,
            model: query.model,
            taskType: query.taskType,
            userId: query.userId,
            page: query.page,
            limit: query.limit,
        });
    }

    // ===== 配额管理 =====

    @Get('quota')
    @ApiOperation({ summary: '获取所有配额配置' })
    async getQuotas() {
        return this.quotaService.findAll();
    }

    @Post('quota')
    @ApiOperation({ summary: '创建配额' })
    async createQuota(@Body() dto: CreateQuotaDto) {
        return this.quotaService.create(dto);
    }

    @Put('quota/:id')
    @ApiOperation({ summary: '更新配额' })
    async updateQuota(@Param('id') id: string, @Body() dto: UpdateQuotaDto) {
        return this.quotaService.update(id, dto);
    }

    @Delete('quota/:id')
    @ApiOperation({ summary: '删除配额' })
    async deleteQuota(@Param('id') id: string) {
        await this.quotaService.delete(id);
        return { success: true };
    }

    // ===== 模型测试场 =====

    @Post('test')
    @ApiOperation({ summary: '模型测试场（不占用配额）' })
    async testModel(@Body() dto: ModelTestDto) {
        return this.modelTestService.testModel(dto);
    }

    // ===== 工具方法 =====

    /**
     * 解析日期范围，默认最近 30 天
     */
    private parseDateRange(query: DateRangeQuery): { startDate: Date; endDate: Date } {
        const endDate = query.endDate ? new Date(query.endDate) : new Date();
        const startDate = query.startDate
            ? new Date(query.startDate)
            : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        return { startDate, endDate };
    }
}
