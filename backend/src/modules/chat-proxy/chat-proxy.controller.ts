import { Controller, Post, Body, Res, Req, UnauthorizedException, HttpCode } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Response, Request } from 'express';
import { ChatProxyService } from './chat-proxy.service';
import { ChatProxyDto } from './dto/chat-proxy.dto';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 带有 JWT 注入用户信息的扩展 Express 请求类型
 *
 * P0-05: 角色标识统一为 roleCodes（string[]），与 AuthenticatedUser 对齐。
 */
interface AuthenticatedRequest extends Request {
  user?: {
    id?: string;
    displayName?: string;
    roleCodes?: string[];
  };
}

@ApiTags('AI助手')
// P0-06.1/P0-06.2: 已移除方法级公开装饰器，类级权限元数据 @RequirePermissions 生效
@RequirePermissions('chat:proxy:use')
@Controller('chat-proxy')
export class ChatProxyController {
  constructor(private readonly chatProxyService: ChatProxyService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'AI助手对话代理' })
  async chatProxy(@Body() dto: ChatProxyDto, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    // P0-06.5: 限流绑定已认证用户 ID，不再允许匿名访问
    // PermissionGuard 已校验 chat:proxy:use 权限，req.user 必然存在；
    // 此处防御性校验以应对 Guard 被绕过或元数据丢失的极端情况
    const userId = req.user?.id;
    if (!userId) {
      throw new UnauthorizedException('用户未认证');
    }

    if (dto.context && req.user) {
      // P0-05: 使用 roleCodes（角色 code）替代 roles[0].name
      dto.context.userRole = req.user.roleCodes?.[0] || dto.context.userRole || 'viewer';
      dto.context.userDisplayName = req.user.displayName || dto.context.userDisplayName || '';
    }

    // 安全审计修复（2026-07-31）：checkRateLimit 改为 async（Redis 实现），需 await
    await this.chatProxyService.checkRateLimit(userId);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    try {
      // P0-06.3: API Key 仅在 Service 层内部获取，Controller 不接触 Key 明文
      const stream = await this.chatProxyService.createStream(dto, userId);
      for await (const chunk of stream) {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (error) {
      const errChunk = { error: { message: (error as Error).message || '流式传输失败' } };
      res.write(`data: ${JSON.stringify(errChunk)}\n\n`);
      res.end();
    }
  }
}
