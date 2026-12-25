import {
    Controller,
    Post,
    Param,
    Body,
    UseGuards,
    HttpCode,
    HttpStatus,
    BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ToolExecutorService } from '../engine/tool-executor.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';

/** 拒绝执行请求 DTO */
class RejectExecutionDto {
    @IsOptional()
    @IsString()
    @MaxLength(512)
    reason?: string;
}

/**
 * 系统助手工具执行确认/拒绝控制器
 *
 * 路由前缀：/api/sprite-assistant
 *
 * 端点清单：
 *   POST /api/sprite-assistant/confirm/:executionId  确认执行 pending 的工具调用
 *   POST /api/sprite-assistant/reject/:executionId   拒绝执行 pending 的工具调用
 *
 * 设计意图：
 *   1. 当 ToolExecutorService.execute() 返回 pending 状态时，前端拿到 executionId
 *   2. 用户在前端确认后调用 /confirm/:executionId，由 ToolExecutorService.executeConfirmed 真正执行
 *   3. 用户拒绝时调用 /reject/:executionId，工具调用被取消并写入拒绝审计
 *   4. 所有端点强制 JWT 认证（防止他人冒用 executionId）
 *
 * 安全约束（C-02 已实现）：
 *   - executionId 为 UUID，5 分钟自动过期（PendingExecutionService TTL）
 *   - 确认/拒绝均传入当前用户 id，服务层原子校验条目归属
 *     （entry.context.userId === actorId）；不匹配或不存在统一返回 404，
 *     防止跨用户确认/拒绝与存在性探测
 *
 * 信息时效：截至 2026-08-14
 */
@ApiTags('系统助手工具确认')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant')
export class SpriteAssistantConfirmController {
    constructor(private readonly executor: ToolExecutorService) { }

    /**
     * 确认执行 pending 的工具调用
     * - 取出待执行条目并真正执行工具（服务层校验条目属于当前用户，否则 404）
     * - 返回执行结果与审计记录
     */
    @Post('confirm/:executionId')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: '确认执行 pending 的工具调用' })
    async confirm(
        @Param('executionId') executionId: string,
        @CurrentUser() user: { id: string },
    ) {
        if (!executionId || executionId.trim().length === 0) {
            throw new BadRequestException('executionId 不能为空');
        }
        const result = await this.executor.executeConfirmed(executionId, user.id);
        return {
            executionId,
            userId: user.id,
            status: 'executed',
            ...result,
        };
    }

    /**
     * 拒绝执行 pending 的工具调用
     * - 从待执行队列移除条目（服务层校验条目属于当前用户，否则 404）
     * - 写入拒绝审计日志
     * - 返回被拒绝的工具名（便于前端展示）
     */
    @Post('reject/:executionId')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({ summary: '拒绝执行 pending 的工具调用' })
    async reject(
        @Param('executionId') executionId: string,
        @CurrentUser() user: { id: string },
        @Body() dto?: RejectExecutionDto,
    ) {
        if (!executionId || executionId.trim().length === 0) {
            throw new BadRequestException('executionId 不能为空');
        }
        const result = await this.executor.rejectConfirmed(executionId, user.id, dto?.reason);
        return {
            executionId: result.executionId,
            userId: user.id,
            status: 'rejected',
            toolName: result.toolName,
            reason: dto?.reason ?? null,
        };
    }
}
