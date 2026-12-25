import {
    Controller,
    Post,
    Get,
    Put,
    Body,
    Param,
    Query,
    UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CustomerFollowupService } from './customer-followup.service';
import {
    CreateFollowupTaskDto,
    UpdateFollowupTaskDto,
    GenerateScriptDto,
    CreateCustomerDto,
    AddCommunicationDto,
    TrackConversionDto,
} from './customer-followup.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 客户跟进控制器
 *
 * 路由前缀：/api/followup
 * 设计意图：
 *   路径与 follow-up 模块区分（/api/follow-up），
 *   本模块面向已建立联系的"客户"的持续跟进。
 *
 * 信息时效：截至 2026-07-15
 */
@ApiTags('客户跟进')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:customer_service')
@Controller('followup')
export class CustomerFollowupController {
    constructor(private readonly service: CustomerFollowupService) { }

    // ===== 任务管理 =====
    @Post('tasks')
    @ApiOperation({ summary: '创建跟进任务（未指派时默认 assignedTo=当前用户）' })
    async createTask(
        @Body() dto: CreateFollowupTaskDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.service.createTask(dto, user?.id);
    }

    @Get('tasks')
    @ApiOperation({ summary: '分页查询跟进任务列表' })
    @ApiQuery({ name: 'customerId', required: false })
    @ApiQuery({ name: 'leadId', required: false })
    @ApiQuery({ name: 'status', required: false })
    @ApiQuery({ name: 'priority', required: false })
    @ApiQuery({ name: 'assignedTo', required: false })
    @ApiQuery({ name: 'keyword', required: false })
    @ApiQuery({ name: 'page', required: false })
    @ApiQuery({ name: 'pageSize', required: false })
    async listTasks(
        @CurrentUser() user: { id: string; roleCodes?: string[] },
        @Query('customerId') customerId?: string,
        @Query('leadId') leadId?: string,
        @Query('status') status?: string,
        @Query('priority') priority?: string,
        @Query('assignedTo') assignedTo?: string,
        @Query('keyword') keyword?: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        // 2026-08-23 IDOR 修复：非 super_admin 强制只查本人任务
        return this.service.getTasks({
            customerId,
            leadId,
            status,
            priority,
            assignedTo,
            keyword,
            page: page ? parseInt(page, 10) : 1,
            pageSize: pageSize ? parseInt(pageSize, 10) : 20,
        }, user);
    }

    @Get('tasks/:id')
    @ApiOperation({ summary: '获取跟进任务详情（仅本人/被指派人）' })
    async getTask(
        @Param('id') id: string,
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        return this.service.getTask(id, user);
    }

    @Put('tasks/:id')
    @ApiOperation({ summary: '更新跟进任务（仅本人/被指派人）' })
    async updateTask(
        @Param('id') id: string,
        @Body() dto: UpdateFollowupTaskDto,
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        return this.service.updateTask(id, dto, user);
    }

    @Post('tasks/:id/complete')
    @ApiOperation({ summary: '标记任务完成（仅本人/被指派人）' })
    async completeTask(
        @Param('id') id: string,
        @Body() body: { notes?: string },
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        return this.service.completeTask(id, body?.notes, user);
    }

    @Post('tasks/:id/cancel')
    @ApiOperation({ summary: '取消跟进任务（终态保护：completed/cancelled 不可取消；仅本人/被指派人）' })
    async cancelTask(
        @Param('id') id: string,
        @Body() body: { reason?: string },
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        return this.service.cancelTask(id, body?.reason, user);
    }

    @Post('tasks/:id/generate-script')
    @ApiOperation({ summary: 'AI 生成跟进话术（仅本人/被指派人任务）' })
    async generateScript(
        @Param('id') id: string,
        @Body() dto: GenerateScriptDto,
        @CurrentUser() user: { id: string; roleCodes?: string[] },
    ) {
        return this.service.generateScript({ ...dto, taskId: id }, user);
    }

    @Post('generate-script')
    @ApiOperation({ summary: 'AI 生成跟进话术（不指定任务，按客户生成）' })
    async generateScriptStandalone(@Body() dto: GenerateScriptDto) {
        return this.service.generateScript(dto);
    }

    // ===== 客户管理 =====
    @Get('customers')
    @ApiOperation({ summary: '搜索客户列表' })
    async searchCustomers(@Query('keyword') keyword?: string) {
        return this.service.searchCustomers(keyword || '');
    }

    @Get('customers/:id')
    @ApiOperation({ summary: '获取客户详情' })
    async getCustomer(@Param('id') id: string) {
        return this.service.getCustomer(id);
    }

    @Post('customers')
    @ApiOperation({ summary: '创建客户' })
    async createCustomer(@Body() dto: CreateCustomerDto) {
        return this.service.createCustomer(dto);
    }

    // ===== 沟通记录 =====
    @Post('customers/:id/communications')
    @ApiOperation({ summary: '添加客户沟通记录' })
    async addCommunication(
        @Param('id') id: string,
        @Body() dto: AddCommunicationDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.service.addCommunicationRecord(id, dto, user?.id);
    }

    @Get('customers/:id/communications')
    @ApiOperation({ summary: '获取客户沟通历史' })
    async getCommunications(
        @Param('id') id: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        return this.service.getCommunicationHistory(
            id,
            page ? parseInt(page, 10) : 1,
            pageSize ? parseInt(pageSize, 10) : 50,
        );
    }

    // ===== 转化追踪 =====
    @Post('customers/:id/conversion')
    @ApiOperation({ summary: '记录客户转化阶段' })
    async trackConversion(
        @Param('id') id: string,
        @Body() dto: TrackConversionDto,
    ) {
        return this.service.trackConversion(id, dto);
    }

    @Get('statistics')
    @ApiOperation({ summary: '获取转化统计' })
    async getStatistics() {
        return this.service.getStatistics();
    }

    // ===== 由 follow-up 模块迁入 =====
    @Get('today')
    @ApiOperation({ summary: '查询当前用户的今日待跟进任务' })
    async listTodayTasks(@CurrentUser() user: { id: string }) {
        return this.service.listTodayTasks(user?.id);
    }

    @Get('funnel')
    @ApiOperation({ summary: '获取任务维度的转化漏斗统计' })
    @ApiQuery({ name: 'startDate', required: false })
    @ApiQuery({ name: 'endDate', required: false })
    async getFunnelStats(
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
    ) {
        return this.service.getFunnelStats({ startDate, endDate });
    }
}
