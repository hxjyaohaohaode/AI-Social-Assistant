import {
  Controller,
  Post,
  Get,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  BadRequestException,
  UnauthorizedException,
  Logger,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiExcludeEndpoint } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { TaskDispatcherService } from './services/task-dispatcher.service';
import { WebhookReceiverService } from './services/webhook-receiver.service';
import { WebhookSignerService } from './services/webhook-signer.service';
import { PublishTaskDto } from './dto/publish-task.dto';
import { CrawlTaskDto } from './dto/crawl-task.dto';
import { CalibrateTaskDto } from './dto/calibrate-task.dto';
import type { WebhookPayload } from './interfaces/bridge-task.interface';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * Cookie 桥接层控制器。
 *
 * 路由设计：
 *   - /cookie-bridge/*           业务接口（需 JWT 认证）
 *   - /internal/cookie-bridge/*  内部接口（Python 子系统调用，签名验证）
 *
 * 信息时效: 截至 2026-07-27
 */
@ApiTags('Cookie 桥接层')
@ApiBearerAuth()
@RequirePermissions('system:admin')
@Controller()
export class CookieBridgeController {
  private readonly logger = new Logger(CookieBridgeController.name);

  constructor(
    private readonly taskDispatcher: TaskDispatcherService,
    private readonly webhookReceiver: WebhookReceiverService,
    private readonly webhookSigner: WebhookSignerService,
  ) {}

  // -------------------- 内部接口（Python 子系统调用） --------------------

  /**
   * Webhook 回调接口（Python 子系统 → NestJS）。
   *
   * 安全策略：
   *   - @Public 装饰跳过 JWT 认证
   *   - 通过 HMAC-SHA256 + Timestamp + Nonce 验证签名
   *   - 签名验证失败返回 401
   *   - 签名密钥由 COOKIE_AUTO_WEBHOOK_SECRET 环境变量配置
   */
  @Public()
  @Post('internal/cookie-bridge/webhook')
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async receiveWebhook(
    @Body() body: WebhookPayload,
    @Headers() headers: Record<string, string>,
  ): Promise<{ code: number; message: string; data: { received: boolean; processed: boolean } }> {
    // 1. 提取签名信息（headers + body 互为冗余）
    const timestampStr = headers['x-cookie-timestamp'] ?? body.timestamp?.toString() ?? '';
    const nonce = headers['x-cookie-nonce'] ?? body.nonce ?? '';
    const signature = headers['x-cookie-signature'] ?? body.signature ?? '';

    const timestamp = Number.parseInt(timestampStr, 10);
    if (!Number.isFinite(timestamp)) {
      throw new BadRequestException('Invalid timestamp');
    }

    // 2. 验证签名（用原始 body 字符串，但 NestJS 已解析为对象，需重新序列化）
    // 注意：生产环境应通过 raw body 中间件获取原始字符串，此处简化处理
    const rawBody = JSON.stringify(body);
    await this.webhookSigner.verify(timestamp, nonce, signature, rawBody);

    // 3. 处理 Webhook
    const result = await this.webhookReceiver.handleWebhook(body);

    return {
      code: 200,
      message: 'ok',
      data: result,
    };
  }

  // -------------------- 业务接口（前端/NestJS 内部调用） --------------------

  @Post('cookie-bridge/publish')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cookie 子系统发布（降级通道）', description: '通过 Cookie 子系统发布视频，作为 OAuth 主链路的降级方案' })
  async publish(@Body() dto: PublishTaskDto) {
    return this.taskDispatcher.dispatchPublishTask({
      platform: dto.platform,
      account: dto.account,
      videoPath: dto.videoPath,
      title: dto.title,
      tags: dto.tags,
      scheduledAt: dto.scheduledAt,
      groupId: dto.groupId,
      contentId: dto.contentId,
      forceSource: dto.forceSource,
    });
  }

  @Post('cookie-bridge/crawl')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cookie 子系统爬取', description: '通过 Cookie 子系统爬取平台数据（搜索/详情/创作者/评论）' })
  async crawl(@Body() dto: CrawlTaskDto) {
    return this.taskDispatcher.dispatchCrawlTask({
      platform: dto.platform,
      crawlType: dto.crawlType,
      account: dto.account,
      keyword: dto.keyword,
      contentUrl: dto.contentUrl,
      creatorId: dto.creatorId,
      limit: dto.limit,
      offset: dto.offset,
    });
  }

  @Post('cookie-bridge/calibrate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '触发数据校准', description: '对比 OAuth 与 Cookie 拉取的数据，发现差异超阈值时告警' })
  async calibrate(@Body() dto: CalibrateTaskDto) {
    return this.taskDispatcher.dispatchCalibrateTask({
      publishRecordId: dto.publishRecordId,
      platform: dto.platform,
      account: dto.account,
      force: dto.force,
    });
  }

  @Post('cookie-bridge/cookie/check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '检测 Cookie 有效性', description: '实时检测 Cookie 是否可用（5 分钟缓存）' })
  async checkCookie(@Body() body: { platform: 'douyin' | 'xiaohongshu' | 'wechat_channel'; account: string; forceRefresh?: boolean }) {
    if (!body.platform || !body.account) {
      throw new BadRequestException('platform 和 account 必填');
    }
    return this.taskDispatcher.checkCookie({
      platform: body.platform,
      account: body.account,
      forceRefresh: body.forceRefresh,
    });
  }

  @Post('cookie-bridge/cookie/login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '启动 Cookie 扫码登录', description: '生成二维码，用户扫码后完成 Cookie 登录' })
  async startCookieLogin(@Body() body: { platform: 'douyin' | 'xiaohongshu' | 'wechat_channel'; account: string }) {
    if (!body.platform || !body.account) {
      throw new BadRequestException('platform 和 account 必填');
    }
    return this.taskDispatcher.startCookieLogin({
      platform: body.platform,
      account: body.account,
    });
  }

  @Get('cookie-bridge/cookie/login/status')
  @ApiOperation({ summary: '查询 Cookie 登录状态' })
  async checkCookieLogin(
    @Query('platform') platform: 'douyin' | 'xiaohongshu' | 'wechat_channel',
    @Query('account') account: string,
  ) {
    if (!platform || !account) {
      throw new BadRequestException('platform 和 account 必填');
    }
    return this.taskDispatcher.checkCookieLogin({ platform, account });
  }

  @Get('cookie-bridge/health')
  @ApiOperation({ summary: 'Python 子系统健康检查' })
  async health() {
    return this.taskDispatcher.healthCheck();
  }

  @Get('cookie-bridge/state')
  @ApiOperation({ summary: '桥接层状态（熔断器 + spawn 通道）' })
  async state() {
    return {
      circuitBreaker: this.taskDispatcher.getCircuitBreakerState(),
      spawnRunner: this.taskDispatcher.getSpawnRunnerState(),
    };
  }
}
