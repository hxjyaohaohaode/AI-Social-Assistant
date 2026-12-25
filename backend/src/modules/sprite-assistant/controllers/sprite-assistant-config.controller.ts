import {
    Controller,
    Get,
    Put,
    Post,
    Body,
    UseGuards,
    BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { SpriteAssistantConfigService, UpdateAssistantConfigDto } from '../services/sprite-assistant-config.service';
import { TrustLevel } from '../enums/trust-level.enum';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';
import { IsString, IsNotEmpty, IsOptional, IsArray, IsIn, MaxLength } from 'class-validator';

/**
 * 测试操作确认请求 DTO
 */
class TestActionRequestDto {
    @IsString()
    @IsNotEmpty({ message: '操作类型不能为空' })
    actionType: string;
}

/**
 * 更新助手配置请求 DTO
 */
class UpdateConfigRequestDto {
    @IsOptional()
    @IsIn([TrustLevel.FULL_TRUST, TrustLevel.PARTIAL_TRUST, TrustLevel.CONFIRM_EACH])
    trustLevel?: TrustLevel;

    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    autoExecuteActions?: string[];

    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    confirmActions?: string[];

    @IsOptional()
    @IsString()
    @MaxLength(4096)
    customPrompt?: string;
}

/**
 * 系统助手配置控制器
 *
 * 路由前缀：/api/sprite-assistant/config
 *
 * 端点清单：
 *   GET  /api/sprite-assistant/config              获取当前用户配置
 *   PUT  /api/sprite-assistant/config              更新当前用户配置
 *   POST /api/sprite-assistant/config/test-action  测试某操作是否需要确认
 *
 * 设计意图：
 *   1. 所有端点强制 JWT 认证，user.id 通过 @CurrentUser 注入
 *   2. 用户仅能管理自己的助手配置（隔离 userId）
 *   3. test-action 用于前端在 UI 上预览操作的确认路径
 *
 * 信息时效：截至 2026-07-19
 */
@ApiTags('系统助手配置')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant/config')
export class SpriteAssistantConfigController {
    constructor(private readonly configService: SpriteAssistantConfigService) { }

    @Get()
    @ApiOperation({ summary: '获取当前用户的助手配置' })
    async getConfig(@CurrentUser() user: { id: string }) {
        return this.configService.getConfig(user.id);
    }

    @Put()
    @ApiOperation({ summary: '更新当前用户的助手配置' })
    async updateConfig(
        @CurrentUser() user: { id: string },
        @Body() dto: UpdateConfigRequestDto,
    ) {
        const updateData: UpdateAssistantConfigDto = {};
        if (dto.trustLevel !== undefined) updateData.trustLevel = dto.trustLevel;
        if (dto.autoExecuteActions !== undefined) updateData.autoExecuteActions = dto.autoExecuteActions;
        if (dto.confirmActions !== undefined) updateData.confirmActions = dto.confirmActions;
        if (dto.customPrompt !== undefined) updateData.customPrompt = dto.customPrompt;
        return this.configService.updateConfig(user.id, updateData);
    }

    @Post('test-action')
    @ApiOperation({ summary: '测试某操作是否需要用户确认' })
    async testAction(
        @CurrentUser() user: { id: string },
        @Body() dto: TestActionRequestDto,
    ) {
        if (!dto.actionType || dto.actionType.trim().length === 0) {
            throw new BadRequestException('actionType 不能为空');
        }
        const needsConfirmation = await this.configService.shouldConfirm(user.id, dto.actionType);
        const config = await this.configService.getConfig(user.id);
        return {
            actionType: dto.actionType,
            needsConfirmation,
            trustLevel: config.trustLevel,
            inAutoExecuteList: config.autoExecuteActions.includes(dto.actionType),
            inConfirmList: config.confirmActions.includes(dto.actionType),
        };
    }
}
