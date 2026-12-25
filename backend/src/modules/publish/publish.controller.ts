import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
  Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PublishService } from './publish.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { ContentEntity } from '../content/entities/content.entity';
import { ForbiddenException } from '@nestjs/common';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/** 发布域操作者身份（2026-08-22 越权修复） */
interface PublishActor {
  id: string;
  roleCodes?: string[];
}

@ApiTags('内容发布')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:publish')
@Controller('publish')
export class PublishController {
  private readonly logger = new Logger(PublishController.name);

  constructor(
    private readonly publishService: PublishService,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
  ) { }

  /** super_admin 旁路判定 */
  private isSuperAdmin(actor: PublishActor): boolean {
    return Array.isArray(actor.roleCodes) && actor.roleCodes.includes('super_admin');
  }

  /**
   * 归属校验（2026-08-22 越权修复）：
   * 发布链路涉及平台账号加密凭证，任何跨用户引用一律拒绝，
   * 且不泄露目标资源是否存在（统一 403 文案）。
   */
  private assertOwned(createdBy: string | undefined | null, actor: PublishActor, kind: string): void {
    if (this.isSuperAdmin(actor)) return;
    if (!createdBy || createdBy !== actor.id) {
      throw new ForbiddenException(`无权操作他人的${kind}`);
    }
  }

  @Post('schedule')
  @ApiOperation({ summary: '批量调度发布' })
  async schedulePublish(
    @Req() req: { user: PublishActor },
    @Body()
    body: {
      contentId: string;
      accountIds: string[];
      platform?: string;
      scheduledAt?: string;
    },
  ) {
    const actor: PublishActor = req.user;

    // 越权修复 1：内容必须属于操作者
    const content = await this.contentRepo.findOne({
      where: { id: body.contentId },
      select: ['id', 'createdBy'],
    });
    if (!content) {
      throw new ForbiddenException('内容不存在或无权访问');
    }
    this.assertOwned(content.createdBy, actor, '内容');

    // 越权修复 2：所有平台账号必须属于操作者（凭证盗用防线）
    const accounts = await this.accountRepo.find({
      where: { id: In(body.accountIds), ...(this.isSuperAdmin(actor) ? {} : { createdBy: actor.id }) },
      select: ['id', 'platform', 'displayName'],
    });
    const foreignIds = body.accountIds.filter((id) => !accounts.some((a) => a.id === id));
    if (foreignIds.length > 0) {
      this.logger.warn(
        `发布越权拦截: user=${actor.id} 引用他人/不存在账号 ${foreignIds.join(',')}`,
      );
      throw new ForbiddenException('包含无权使用的平台账号');
    }

    const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : undefined;
    const userId = actor.id;

    const results = await Promise.all(
      body.accountIds.map(async (accountId) => {
        const account = accounts.find((a) => a.id === accountId);
        // 归属校验已通过：账号必然存在，platform 兜底仅防御并发删除窗口
        const platform = body.platform || account?.platform || 'unknown';
        return this.publishService.schedulePublish(
          body.contentId,
          platform,
          accountId,
          userId,
          scheduledAt,
        );
      }),
    );

    return results;
  }

  @Get('records')
  @ApiOperation({ summary: '获取发布记录列表' })
  async getRecords(
    @Req() req: { user: PublishActor },
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('status') status?: string,
    @Query('platform') platform?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    // 越权修复：非 super_admin 仅见本人记录
    return this.publishService.getRecords(Number(page), Number(pageSize), {
      status,
      platform,
      startDate,
      endDate,
    }, { id: req.user.id, roleCodes: req.user.roleCodes });
  }

  @Get('records/:id')
  @ApiOperation({ summary: '获取发布记录详情' })
  async getRecordById(
    @Req() req: { user: PublishActor },
    @Param('id') id: string,
  ) {
    return this.publishService.getRecordById(id, { id: req.user.id, roleCodes: req.user.roleCodes });
  }

  @Post('retry/:id')
  @ApiOperation({ summary: '重试失败的发布任务' })
  async retryPublish(
    @Req() req: { user: PublishActor },
    @Param('id') id: string,
  ) {
    return this.publishService.retryPublish(id, req.user.id, req.user.roleCodes);
  }

  @Post('records/:id/delete')
  @ApiOperation({ summary: '删除发布记录' })
  async deleteRecord(
    @Req() req: { user: PublishActor },
    @Param('id') id: string,
  ) {
    await this.publishService.deleteRecord(id, { id: req.user.id, roleCodes: req.user.roleCodes });
    return { success: true };
  }

  /**
   * Task 16.2: 获取平台推荐发布时间窗口
   *
   * 设计意图：提供轻量级静态规则查询，不调用 LLM，供 SmartSchedulerModal 之外的快速参考使用
   */
  @Get('recommended-time')
  @ApiOperation({ summary: '获取平台推荐发布时间窗口（Task 16.2）' })
  async getRecommendedTime(
    @Query('platform') platform?: string,
  ): Promise<{
    items: Array<{
      platform: string;
      recommendedTimes: Array<{ time: string; score: number; reason: string }>;
    }>;
  }> {
    return this.publishService.getRecommendedTime(platform);
  }

  /**
   * Task 16.5: 平台发布结果回传接口
   *
   * 设计意图：供平台异步回调使用（如视频号/小红书审核完成后回传最终结果），
   * 支持外部触发失败重试回传，与 executePublish 内部流程互补
   */
  @Post(':id/result')
  @ApiOperation({ summary: '平台发布结果回传（Task 16.5）' })
  async reportPublishResult(
    @Req() req: { user: PublishActor },
    @Param('id') id: string,
    @Body()
    body: {
      status: 'published' | 'failed' | 'under_review';
      platformPostId?: string;
      platformPostUrl?: string;
      errorMessage?: string;
    },
  ) {
    // 越权修复（2026-08-22）：仅记录所有者或 super_admin 可回传结果，
    // 堵住"任意用户伪造发布成功并注入 postId/URL"的数据污染链
    return this.publishService.reportPublishResult(id, body, {
      id: req.user.id,
      roleCodes: req.user.roleCodes,
    });
  }
}
