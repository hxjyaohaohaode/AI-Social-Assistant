import {
    Controller,
    Get,
    Param,
    Query,
    Res,
    UseGuards,
    BadRequestException,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { AuditLogService, AuditQueryFilters } from './audit-log.service';
import { AuditAction } from '../entities/audit-log.entity';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { RequirePermissions } from '../../modules/auth/decorators/permissions.decorator';

/**
 * 审计日志查询控制器 — 提供审计日志的查询、导出、实体/用户历史接口。
 *
 * 路由前缀：/api/audit-logs（全局前缀 api + 本控制器 audit-logs）
 *
 * 端点清单：
 *   GET  /api/audit-logs                          多维查询（需 audit.view 权限）
 *   GET  /api/audit-logs/export                   导出 CSV/JSON（需 audit.export 权限）
 *   GET  /api/audit-logs/entity/:entityType/:id   实体变更历史（需 audit.view）
 *   GET  /api/audit-logs/user/:userId             用户操作历史（需 audit.view）
 *
 * 设计意图：
 *   1. 所有端点强制 JWT 认证 + 审计相关权限
 *   2. 查询与导出分离：查询走 JSON 响应，导出走文件流响应
 *   3. 导出格式支持 CSV（带 BOM 头，Excel 友好）与 JSON 两种
 *   4. 查询参数支持多维度筛选：userId/action/entityType/entityId/时间范围/关键词
 *
 * 信息时效：截至 2026-07-19
 */
@ApiTags('审计日志')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('audit.view')
@Controller('audit-logs')
export class AuditLogController {
    constructor(private readonly auditLogService: AuditLogService) { }

    @Get()
    @RequirePermissions('audit.view')
    @ApiOperation({ summary: '查询审计日志（支持多维筛选+分页）' })
    @ApiQuery({ name: 'userId', required: false })
    @ApiQuery({ name: 'action', required: false })
    @ApiQuery({ name: 'entityType', required: false })
    @ApiQuery({ name: 'entityId', required: false })
    @ApiQuery({ name: 'startDate', required: false })
    @ApiQuery({ name: 'endDate', required: false })
    @ApiQuery({ name: 'keyword', required: false })
    @ApiQuery({ name: 'page', required: false })
    @ApiQuery({ name: 'pageSize', required: false })
    async query(
        @Query('userId') userId?: string,
        @Query('action') action?: AuditAction,
        @Query('entityType') entityType?: string,
        @Query('entityId') entityId?: string,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('keyword') keyword?: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        const filters: AuditQueryFilters = {
            userId,
            action,
            entityType,
            entityId,
            startDate: startDate ? new Date(startDate) : undefined,
            endDate: endDate ? new Date(endDate) : undefined,
            keyword,
            page: page ? Number(page) : 1,
            pageSize: pageSize ? Number(pageSize) : 20,
        };
        return this.auditLogService.query(filters);
    }

    @Get('export')
    @RequirePermissions('audit.export')
    @ApiOperation({ summary: '导出审计日志（CSV/JSON）' })
    @ApiQuery({ name: 'format', required: false, enum: ['csv', 'json'] })
    async export(
        @Res({ passthrough: false }) res: Response,
        @Query('format') format?: 'csv' | 'json',
        @Query('userId') userId?: string,
        @Query('action') action?: AuditAction,
        @Query('entityType') entityType?: string,
        @Query('entityId') entityId?: string,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('keyword') keyword?: string,
    ) {
        const fmt: 'csv' | 'json' = format === 'json' ? 'json' : 'csv';
        const filters: AuditQueryFilters = {
            userId,
            action,
            entityType,
            entityId,
            startDate: startDate ? new Date(startDate) : undefined,
            endDate: endDate ? new Date(endDate) : undefined,
            keyword,
        };
        const result = await this.auditLogService.export(filters, fmt);
        res.setHeader('Content-Type', result.contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
        res.send(result.content);
    }

    @Get('entity/:entityType/:entityId')
    @RequirePermissions('audit.view')
    @ApiOperation({ summary: '查询实体变更历史' })
    async getEntityHistory(
        @Param('entityType') entityType: string,
        @Param('entityId') entityId: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        return this.auditLogService.getEntityHistory(entityType, entityId, {
            page: page ? Number(page) : 1,
            pageSize: pageSize ? Number(pageSize) : 20,
        });
    }

    @Get('user/:userId')
    @RequirePermissions('audit.view')
    @ApiOperation({ summary: '查询用户操作历史' })
    async getUserActions(
        @Param('userId') userId: string,
        @Query('action') action?: AuditAction,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        if (!userId) {
            throw new BadRequestException('userId 必填');
        }
        return this.auditLogService.getUserActions(
            userId,
            {
                startDate: startDate ? new Date(startDate) : undefined,
                endDate: endDate ? new Date(endDate) : undefined,
            },
            {
                action,
                page: page ? Number(page) : 1,
                pageSize: pageSize ? Number(pageSize) : 20,
            },
        );
    }
}
