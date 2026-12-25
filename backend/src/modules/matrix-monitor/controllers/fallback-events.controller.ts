import {
  Controller,
  Get,
  Query,
  UseGuards,
  BadRequestException,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { FallbackEventEntity } from '../../../common/fallback/fallback-event.entity';
import { FallbackLayer } from '../../../common/fallback/fallback-strategy.types';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';

/**
 * 兜底矩阵事件查询控制器（deep-harden-fallback-matrix Task 3.4）。
 *
 * 职责：为矩阵监控页提供 fallback_events 只读查询（最近降级/改派/冷却/挂起事件），
 * 支持 layer 过滤（8 层枚举白名单校验）与 limit（1-100，默认 20）。
 *
 * 路由前缀：/api/matrix-monitor/fallback-events（与 account-health.controller 同模块口径）
 *
 * 信息时效：截至 2026-08-14
 */
@ApiTags('兜底矩阵事件')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:matrix')
@Controller('matrix-monitor')
export class FallbackEventsController {
  constructor(
    @InjectRepository(FallbackEventEntity)
    private readonly eventRepo: Repository<FallbackEventEntity>,
  ) {}

  @Get('fallback-events')
  @ApiOperation({ summary: '最近兜底事件（降级/改派/冷却/挂起，只读）' })
  @ApiQuery({ name: 'layer', required: false, enum: FallbackLayer })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async listEvents(
    @Query('layer') layer?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit = 20,
  ): Promise<{ items: FallbackEventEntity[]; total: number }> {
    if (layer && !Object.values(FallbackLayer).includes(layer as FallbackLayer)) {
      throw new BadRequestException(
        `非法 layer 参数: ${layer}（合法值: ${Object.values(FallbackLayer).join('/')})`,
      );
    }
    const take = Math.min(Math.max(limit, 1), 100);
    const where = layer ? { layer: layer as FallbackLayer } : {};
    const [items, total] = await this.eventRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      take,
    });
    return { items, total };
  }
}