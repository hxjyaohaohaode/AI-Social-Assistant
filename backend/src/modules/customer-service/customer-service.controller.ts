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
import { CustomerServiceService } from './customer-service.service';
import { SendMessageDto, WebhookMessageDto } from './customer-service.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { WebhookSignatureGuard } from './guards/webhook-signature.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 智能客服控制器
 *
 * 路由前缀：/api/customer-service
 *
 * 设计意图：
 *   1. 与 ai-customer-service 模块的 /api/customer-service/conversations 路径不冲突
 *   2. 本模块路径：/api/customer-service/sessions/* 等
 *   3. webhook 入口开放给各平台调用（@Public），通过签名验证由各适配器实现
 *
 * 信息时效：截至 2026-07-15
 */
@ApiTags('智能客服-会话')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:customer_service')
@Controller('customer-service')
export class CustomerServiceController {
    constructor(private readonly service: CustomerServiceService) { }

    // ===== 会话列表与消息查询 =====
    @Get('sessions')
    @ApiOperation({ summary: '获取会话列表（支持平台/状态/关键词筛选）' })
    @ApiQuery({ name: 'platform', required: false })
    @ApiQuery({ name: 'status', required: false })
    @ApiQuery({ name: 'keyword', required: false })
    @ApiQuery({ name: 'page', required: false })
    @ApiQuery({ name: 'pageSize', required: false })
    async getSessions(
        @Query('platform') platform?: string,
        @Query('status') status?: string,
        @Query('keyword') keyword?: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        return this.service.getSessions({
            platform,
            status,
            keyword,
            page: page ? parseInt(page, 10) : 1,
            pageSize: pageSize ? parseInt(pageSize, 10) : 20,
        });
    }

    @Get('sessions/:id')
    @ApiOperation({ summary: '获取会话详情' })
    async getSession(@Param('id') id: string) {
        return this.service.getSession(id);
    }

    @Get('sessions/:id/messages')
    @ApiOperation({ summary: '获取会话消息列表（按时间正序）' })
    async getMessages(
        @Param('id') id: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        return this.service.getMessages(
            id,
            page ? parseInt(page, 10) : 1,
            pageSize ? parseInt(pageSize, 10) : 50,
        );
    }

    @Post('sessions/:id/messages')
    @ApiOperation({ summary: '客服发送消息（自动切换为人工接管）' })
    async sendMessage(
        @Param('id') id: string,
        @Body() dto: SendMessageDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.service.sendMessage(id, dto, user?.id);
    }

    @Post('sessions/:id/read')
    @ApiOperation({ summary: '标记会话为已读（清零未读计数）' })
    async markAsRead(@Param('id') id: string) {
        await this.service.resetUnreadCount(id);
        return { success: true };
    }

    // ===== AI 自动回复 + 人工接管切换 =====
    @Post('sessions/:id/ai-reply')
    @ApiOperation({ summary: '生成并发送 AI 自动回复' })
    async sendAiReply(
        @Param('id') id: string,
        @Body() body: { reply?: string },
    ) {
        return this.service.sendAiReply(id, body?.reply);
    }

    @Post('sessions/:id/ai-reply/preview')
    @ApiOperation({ summary: '预览 AI 生成的回复（不发送）' })
    async previewAiReply(@Param('id') id: string) {
        return this.service.generateAiReply(id);
    }

    @Post('sessions/:id/takeover')
    @ApiOperation({ summary: '人工接管会话' })
    async takeover(
        @Param('id') id: string,
        @CurrentUser() user: { id: string },
    ) {
        return this.service.takeoverByAgent(id, user?.id);
    }

    @Post('sessions/:id/release')
    @ApiOperation({ summary: '释放会话回 AI 处理' })
    async release(@Param('id') id: string) {
        return this.service.releaseToAi(id);
    }

    @Get('sessions/:id/status')
    @ApiOperation({ summary: '获取会话状态（AI/人工处理中/等待接管）' })
    async getStatus(@Param('id') id: string) {
        return this.service.getSessionStatus(id);
    }

    @Post('sessions/:id/close')
    @ApiOperation({ summary: '关闭会话' })
    async close(@Param('id') id: string) {
        return this.service.closeSession(id);
    }

    // ===== 多平台消息聚合 =====
    // 2026-08-23 P2 越权收紧：按任意 userId 枚举消息属管理动作，
    // 收紧至 super_admin/admin（PermissionGuard 已内联 @Roles 强制校验）
    @Roles('super_admin', 'admin')
    @Get('aggregate/:userId')
    @ApiOperation({ summary: '聚合指定平台用户的多平台消息（仅 super_admin/admin）' })
    async aggregate(
        @Param('userId') userId: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        return this.service.aggregateMultiPlatformMessages(
            userId,
            page ? parseInt(page, 10) : 1,
            pageSize ? parseInt(pageSize, 10) : 100,
        );
    }

    // ===== Webhook 入口（各平台消息推送） =====
    // 设计说明（P0-07）：
    //   - @Public 跳过全局 JwtAuthGuard（webhook 由平台服务调用，无用户 JWT 身份）
    //   - @UseGuards(WebhookSignatureGuard) 提供签名验证替代 JWT 认证
    //   - HMAC-SHA256 + 时间窗口 ±5 分钟 + Redis 一次性消耗，防伪造/重放/篡改
    //   - 缺少签名头或签名不匹配均返回 401（fail-closed）
    @Public()
    @UseGuards(WebhookSignatureGuard)
    @Post('webhook/:platform')
    @ApiOperation({ summary: '平台 webhook 入口（接收各平台消息推送，需签名验证）' })
    async webhook(
        @Param('platform') platform: string,
        @Body() dto: WebhookMessageDto,
    ) {
        // Guard 已校验签名合法性，此处直接信任并处理消息
        return this.service.receiveMessage(platform, dto);
    }
}
