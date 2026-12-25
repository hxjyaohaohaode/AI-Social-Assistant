import {
    Controller,
    Get,
    Post,
    Body,
    Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuditService } from '../services/audit.service';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';

/**
 * 历史回溯审计控制器（Task 28）
 *
 * 端点：
 * - GET  /sprite-assistant/audit/timeline  时间轴（按日期分组）
 * - POST /sprite-assistant/audit/search    自然语言查询历史
 * - POST /sprite-assistant/audit/record    记录交互（内部调用）
 */
@ApiTags('历史回溯审计')
@ApiBearerAuth()
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant/audit')
export class AuditController {
    constructor(private readonly auditService: AuditService) { }

    @Get('timeline')
    @ApiOperation({ summary: '获取时间轴（按日期分组）' })
    async timeline(
        @CurrentUser() user: { id: string },
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
    ) {
        return this.auditService.getTimeline(user.id, {
            startDate: startDate ? new Date(startDate) : undefined,
            endDate: endDate ? new Date(endDate) : undefined,
        });
    }

    @Post('search')
    @ApiOperation({ summary: '自然语言查询历史' })
    async search(
        @Body() body: { query: string },
        @CurrentUser() user: { id: string },
    ) {
        return this.auditService.searchHistory(user.id, body.query);
    }

    @Post('record')
    @ApiOperation({ summary: '记录交互历史（内部调用）' })
    async record(
        @Body() body: {
            sessionId?: string;
            actionType: 'query' | 'create' | 'operate' | 'analyze';
            input: string;
            output: string;
            metadata?: Record<string, unknown>;
            durationMs?: number;
        },
        @CurrentUser() user: { id: string },
    ) {
        return this.auditService.recordInteraction({
            userId: user.id,
            ...body,
        });
    }
}
