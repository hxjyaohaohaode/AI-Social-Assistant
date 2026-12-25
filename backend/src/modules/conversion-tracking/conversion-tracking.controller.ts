import {
    Controller,
    Post,
    Get,
    Body,
    Param,
    Query,
    UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { ConversionTrackingService } from './services/conversion-tracking.service';
import { RepurchaseAnalysisService } from './services/repurchase-analysis.service';
import {
    CreateConversionEventDto,
    QueryConversionEventsDto,
    QueryRepurchaseReminderDto,
} from './dto/conversion-tracking.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 转化追踪控制器
 *
 * 路由前缀：/api/conversion-tracking
 *
 * 设计意图：
 *   1. 提供转化事件 CRUD 入口
 *   2. 提供 LTV 计算、转化漏斗分析、转化率统计
 *   3. 提供复购客户识别、复购提醒、复购周期分析
 *
 * 信息时效：截至 2026-07-18
 */
@ApiTags('转化追踪')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('analytics:view')
@Controller('conversion-tracking')
export class ConversionTrackingController {
    constructor(
        private readonly trackingService: ConversionTrackingService,
        private readonly repurchaseService: RepurchaseAnalysisService,
    ) { }

    // ===== 转化事件 CRUD =====

    @Post('events')
    @ApiOperation({ summary: '记录转化事件（下单/付款/复购/退款/流失）' })
    async recordEvent(
        @Body() dto: CreateConversionEventDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.trackingService.recordEvent(dto, user?.id);
    }

    @Post('events/batch')
    @ApiOperation({ summary: '批量记录转化事件' })
    async batchRecordEvents(
        @Body() body: { events: CreateConversionEventDto[] },
        @CurrentUser() user: { id: string },
    ) {
        return this.trackingService.batchRecordEvents(body.events ?? [], user?.id);
    }

    @Get('events')
    @ApiOperation({ summary: '分页查询转化事件' })
    async getEvents(@Query() query: QueryConversionEventsDto) {
        return this.trackingService.getEvents(query);
    }

    // ===== LTV 与转化率分析 =====

    @Get('ltv/:customerId')
    @ApiOperation({ summary: '计算客户生命周期价值（LTV）' })
    async calculateLTV(@Param('customerId') customerId: string) {
        return this.trackingService.calculateLTV(customerId);
    }

    @Get('funnel')
    @ApiOperation({ summary: '转化漏斗分析（线索→跟进→成交→复购）' })
    @ApiQuery({ name: 'startDate', required: false })
    @ApiQuery({ name: 'endDate', required: false })
    async getFunnel(
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
    ) {
        return this.trackingService.getFunnelAnalysis(startDate, endDate);
    }

    @Get('conversion-rate')
    @ApiOperation({ summary: '转化率统计' })
    @ApiQuery({ name: 'startDate', required: false })
    @ApiQuery({ name: 'endDate', required: false })
    async getConversionRate(
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
    ) {
        return this.trackingService.getConversionRate(startDate, endDate);
    }

    // ===== 复购分析 =====

    @Get('repurchase/customers')
    @ApiOperation({ summary: '识别高价值复购客户' })
    @ApiQuery({ name: 'limit', required: false })
    async identifyRepurchaseCustomers(@Query('limit') limit?: string) {
        return this.repurchaseService.identifyRepurchaseCustomers(
            limit ? Number(limit) : 100,
        );
    }

    @Get('repurchase/reminders')
    @ApiOperation({ summary: '复购提醒：识别应复购但未复购的客户' })
    async getRepurchaseReminders(@Query() query: QueryRepurchaseReminderDto) {
        return this.repurchaseService.getRepurchaseReminders(query.cycleDays ?? 30);
    }

    @Get('repurchase/cycle-analysis')
    @ApiOperation({ summary: '复购周期分析（平均/中位数/分布）' })
    async analyzeRepurchaseCycle() {
        return this.repurchaseService.analyzeRepurchaseCycle();
    }
}
