import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, type FindOptionsWhere, type QueryDeepPartialEntity } from 'typeorm';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { MatrixOAuthService } from './matrix-oauth.service';
import { resolveScope, isAllScope } from '../../../common/utils/actor-scope.util';
import type { ScopedActor, ActorScope } from '../../../common/utils/actor-scope.util';

/**
 * 账号矩阵批量操作服务（Task 2.2 / H-04）
 *
 * 设计意图：
 * 1. 批量改状态/刷新 token/导出元数据三条批量链路，全部按 resolveScope 复合
 *    createdBy 条件执行（scope=OWN 时强制 createdBy=actor.id），affected=0 计入
 *    failedIds（不存在与越权不可区分，防存在性探测）。
 * 2. 批量刷新 token 复用 MatrixOAuthService.refreshOAuthToken 单账号链路
 *    （含加解密、平台分支、操作日志），逐条汇总成功/失败明细。
 * 3. 导出仅含元数据（绝不含 accessToken/refreshToken/cookieData 凭证字段）。
 */
@Injectable()
export class MatrixBatchService {
  private readonly logger = new Logger(MatrixBatchService.name);

  constructor(
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly oauthService: MatrixOAuthService,
  ) {}

  /** 批量设置账号状态（active/disabled；owner 条件原子更新） */
  async batchSetStatus(
    ids: string[],
    status: string,
    actor: ScopedActor,
  ): Promise<{ updated: number; failed: number; failedIds: string[] }> {
    const validStatuses = ['active', 'disabled', 'expired', 'warning', 'banned'];
    if (!validStatuses.includes(status)) {
      throw new BadRequestException(`无效账号状态: ${status}`);
    }
    const scope = resolveScope(actor);
    const failedIds: string[] = [];
    let updated = 0;
    for (const id of ids) {
      const result = await this.accountRepo.update(
        this.ownerCriteria(id, scope),
        { accountStatus: status } as QueryDeepPartialEntity<PlatformAccountEntity>,
      );
      if (result.affected) {
        updated += 1;
      } else {
        failedIds.push(id);
      }
    }
    this.logger.log(`批量设置账号状态: total=${ids.length} updated=${updated} failed=${failedIds.length} by=${actor.id}`);
    return { updated, failed: failedIds.length, failedIds };
  }

  /** 批量刷新 OAuth token（先圈定 owner 范围，再复用单账号刷新链路） */
  async batchRefreshToken(
    ids: string[],
    actor: ScopedActor,
  ): Promise<{
    refreshed: number;
    failed: number;
    details: Array<{ accountId: string; reason: string }>;
  }> {
    const scope = resolveScope(actor);
    const where: FindOptionsWhere<PlatformAccountEntity> = { id: In(ids) };
    if (!isAllScope(scope)) {
      where.createdBy = scope.ownerId;
    }
    const owned = await this.accountRepo.find({ where, select: ['id'] });
    const ownedIds = new Set(owned.map((a) => a.id));

    const details: Array<{ accountId: string; reason: string }> = [];
    let refreshed = 0;
    for (const id of ids) {
      if (!ownedIds.has(id)) {
        details.push({ accountId: id, reason: '账号不存在或无权操作' });
        continue;
      }
      try {
        const result = await this.oauthService.refreshOAuthToken(id);
        // 单账号链路对不支持平台返回 message 而不抛错，视为失败并透传原因
        if (result && typeof result.message === 'string' && result.message.includes('暂未支持')) {
          details.push({ accountId: id, reason: result.message });
        } else {
          refreshed += 1;
        }
      } catch (err) {
        details.push({ accountId: id, reason: (err as Error).message });
      }
    }
    this.logger.log(`批量刷新token: total=${ids.length} refreshed=${refreshed} failed=${details.length} by=${actor.id}`);
    return { refreshed, failed: details.length, details };
  }

  /** 导出账号元数据（owner 口径；ids 为空导出全部可见；不含凭证字段） */
  async listForExport(ids: string[], actor: ScopedActor, limit = 5000): Promise<PlatformAccountEntity[]> {
    const scope = resolveScope(actor);
    const where: FindOptionsWhere<PlatformAccountEntity> = {};
    if (!isAllScope(scope)) {
      where.createdBy = scope.ownerId;
    }
    if (ids.length > 0) {
      where.id = In(ids);
    }
    return this.accountRepo.find({ where, order: { createdAt: 'DESC' }, take: Math.min(limit, 5000) });
  }

  private ownerCriteria(id: string, scope: ActorScope): FindOptionsWhere<PlatformAccountEntity> {
    return isAllScope(scope) ? { id } : { id, createdBy: scope.ownerId };
  }
}