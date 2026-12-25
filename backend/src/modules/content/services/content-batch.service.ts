import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, type FindOptionsWhere } from 'typeorm';
import { ContentEntity } from '../entities/content.entity';
import { ContentService } from '../content.service';
import { resolveScope, isAllScope } from '../../../common/utils/actor-scope.util';
import type { ScopedActor, ActorScope } from '../../../common/utils/actor-scope.util';

/**
 * 内容批量操作服务（Task 2.2 / H-04）
 *
 * 事务语义：逐条独立执行 + 结果汇总（{affected, failed, failedIds}）。
 * 选择"逐条汇总"而非"全成功否则全回滚"的原因：
 *   批量删除/打标为幂等操作，部分失败时已成功条目回滚反而会造成用户困惑；
 *   响应中明确给出失败明细，由前端向用户展示 N/M 成功，语义无歧义。
 *
 * owner 口径（与 Task 1.3 content.service 同源）：
 *   每条 UPDATE 均带 resolveScope 复合条件（scope=OWN 时强制 createdBy=actor.id），
 *   affected=0 一律计入 failedIds（不存在与越权不可区分，防存在性探测）。
 */
@Injectable()
export class ContentBatchService {
  private readonly logger = new Logger(ContentBatchService.name);

  constructor(
    private readonly contentService: ContentService,
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
  ) {}

  /** 批量软删除（走回收站，复用单条 remove 的完整链路） */
  async batchDelete(
    ids: string[],
    actor: ScopedActor,
    permanent = false,
  ): Promise<{ deleted: number; failed: number; failedIds: string[] }> {
    const failedIds: string[] = [];
    let deleted = 0;
    for (const id of ids) {
      try {
        if (permanent) {
          // 彻底删除：owner 条件原子删除，affected=0 视为失败
          const scope = resolveScope(actor);
          const result = await this.contentRepo.delete(this.ownerCriteria(id, scope));
          if (result.affected) {
            deleted += 1;
          } else {
            failedIds.push(id);
          }
        } else {
          await this.contentService.remove(id, actor);
          deleted += 1;
        }
      } catch {
        failedIds.push(id);
      }
    }
    this.logger.log(`批量删除内容: total=${ids.length} deleted=${deleted} failed=${failedIds.length} by=${actor.id}`);
    return { deleted, failed: failedIds.length, failedIds };
  }

  /** 批量打标（合并或覆盖 hashtags；owner 条件原子更新） */
  async batchTag(
    ids: string[],
    tags: string[],
    mode: 'add' | 'replace' | 'remove',
    actor: ScopedActor,
  ): Promise<{ updated: number; failed: number; failedIds: string[] }> {
    const scope = resolveScope(actor);
    const failedIds: string[] = [];
    let updated = 0;

    for (const id of ids) {
      try {
        let nextTags = tags;
        if (mode !== 'replace') {
          const existing = await this.contentRepo.findOne({
            where: this.ownerCriteria(id, scope),
            select: ['id', 'hashtags'],
          });
          if (!existing) {
            failedIds.push(id);
            continue;
          }
          nextTags = mode === 'add'
            ? Array.from(new Set([...(existing.hashtags || []), ...tags]))
            : (existing.hashtags || []).filter((tag) => !tags.includes(tag));
        }
        const result = await this.contentRepo.update(this.ownerCriteria(id, scope), {
          hashtags: nextTags,
        });
        if (result.affected) {
          updated += 1;
        } else {
          failedIds.push(id);
        }
      } catch {
        failedIds.push(id);
      }
    }
    this.logger.log(`批量打标内容: total=${ids.length} updated=${updated} failed=${failedIds.length} by=${actor.id}`);
    return { updated, failed: failedIds.length, failedIds };
  }

  /** 导出内容元数据（owner 口径过滤；ids 为空时导出全部可见内容，上限保护） */
  async listForExport(ids: string[], actor: ScopedActor, limit = 5000): Promise<ContentEntity[]> {
    const scope = resolveScope(actor);
    const where: FindOptionsWhere<ContentEntity> = {};
    if (!isAllScope(scope)) {
      where.createdBy = scope.ownerId;
    }
    if (ids.length > 0) {
      where.id = In(ids);
    }
    return this.contentRepo.find({
      where,
      order: { createdAt: 'DESC' },
      take: Math.min(limit, 5000),
    });
  }

  /** owner 复合条件（scope=OWN 时强制 createdBy） */
  private ownerCriteria(id: string, scope: ActorScope): FindOptionsWhere<ContentEntity> {
    return isAllScope(scope) ? { id } : { id, createdBy: scope.ownerId };
  }
}