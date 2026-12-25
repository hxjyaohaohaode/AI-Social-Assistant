import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, type FindOptionsWhere, type QueryDeepPartialEntity } from 'typeorm';
import { LeadEntity } from '../lead.entity';
import { LeadScoringService } from './lead-scoring.service';
import { LeadCollectionService } from './lead-collection.service';
import { resolveScope, isAllScope } from '../../../common/utils/actor-scope.util';
import type { ScopedActor, ActorScope } from '../../../common/utils/actor-scope.util';

/**
 * 线索批量操作服务（Task 2.2 / H-04）
 *
 * 事务语义：逐条独立执行 + 结果汇总（与前端 useLeadEngine 提示语一致：N/M 成功）。
 *
 * owner 口径（与 Task 1.3 同源）：
 *   LeadEntity.userId 为线索归属字段；scope=OWN 时所有批量条件强制 userId=actor.id，
 *   affected=0 计入 failedIds（不存在与越权不可区分）。
 *
 * 复用既有单条能力：
 *   - 评分：LeadScoringService.scoreLead（真实评分逻辑）
 *   - 分配：LeadCollectionService.assignLead（指定/负载均衡双策略 + 跟进任务 + 通知）
 */
@Injectable()
export class LeadBatchService {
  private readonly logger = new Logger(LeadBatchService.name);

  constructor(
    @InjectRepository(LeadEntity)
    private readonly leadRepo: Repository<LeadEntity>,
    private readonly scoringService: LeadScoringService,
    private readonly collectionService: LeadCollectionService,
  ) {}

  /** 批量评分（按选中 IDs 精确评分） */
  async batchScoreByIds(
    ids: string[],
    actor: ScopedActor,
  ): Promise<{ total: number; scored: number; failed: number; failedIds?: string[] }> {
    const ownedIds = await this.filterOwnedIds(ids, actor);
    const failedIds: string[] = [...ids.filter((id) => !ownedIds.includes(id))];
    let scored = 0;
    for (const id of ownedIds) {
      try {
        await this.scoringService.scoreLead(id);
        scored += 1;
      } catch {
        failedIds.push(id);
      }
    }
    this.logger.log(`批量评分: total=${ids.length} scored=${scored} failed=${failedIds.length} by=${actor.id}`);
    return { total: ids.length, scored, failed: failedIds.length, failedIds };
  }

  /** 批量分配（指定 userId 或负载均衡；复用既有 assignLead 单条链路） */
  async batchAssign(
    ids: string[],
    userId: string | undefined,
    actor: ScopedActor,
  ): Promise<{
    assigned: number;
    failed: number;
    failedIds?: string[];
    details: Array<{ leadId: string; assignedTo: string; reason: string }>;
  }> {
    const ownedIds = await this.filterOwnedIds(ids, actor);
    const failedIds: string[] = [...ids.filter((id) => !ownedIds.includes(id))];
    const details: Array<{ leadId: string; assignedTo: string; reason: string }> = [];
    let assigned = 0;
    for (const id of ownedIds) {
      try {
        const result = await this.collectionService.assignLead(id, userId);
        assigned += 1;
        details.push({ leadId: id, assignedTo: result.assignedTo, reason: result.reason });
      } catch {
        failedIds.push(id);
      }
    }
    this.logger.log(`批量分配: total=${ids.length} assigned=${assigned} failed=${failedIds.length} by=${actor.id}`);
    return { assigned, failed: failedIds.length, failedIds, details };
  }

  /** 批量变更状态（owner 条件原子更新，状态机校验同单条端点） */
  async batchUpdateStatus(
    ids: string[],
    status: string,
    actor: ScopedActor,
  ): Promise<{ updated: number; failed: number; failedIds?: string[] }> {
    const validStatuses = ['new', 'contacted', 'qualified', 'converted', 'lost'];
    if (!validStatuses.includes(status)) {
      throw new BadRequestException(`无效状态: ${status}, 有效值: ${validStatuses.join(',')}`);
    }
    const scope = resolveScope(actor);
    const failedIds: string[] = [];
    let updated = 0;
    for (const id of ids) {
      const result = await this.leadRepo.update(
        this.ownerCriteria(id, scope),
        { status: status as LeadEntity['status'] } as QueryDeepPartialEntity<LeadEntity>,
      );
      if (result.affected) {
        updated += 1;
      } else {
        failedIds.push(id);
      }
    }
    this.logger.log(`批量状态变更: total=${ids.length} updated=${updated} failed=${failedIds.length} by=${actor.id}`);
    return { updated, failed: failedIds.length, failedIds };
  }

  /** 导出线索元数据（owner 口径；ids 为空导出全部可见，上限保护） */
  async listForExport(ids: string[], actor: ScopedActor, limit = 5000): Promise<LeadEntity[]> {
    const scope = resolveScope(actor);
    const where: FindOptionsWhere<LeadEntity> = {};
    if (!isAllScope(scope)) {
      where.userId = scope.ownerId;
    }
    if (ids.length > 0) {
      where.id = In(ids);
    }
    return this.leadRepo.find({ where, order: { createdAt: 'DESC' }, take: Math.min(limit, 5000) });
  }

  /** 圈定 owner 范围内的 ids（越权/不存在的 id 不进入执行，统一计失败） */
  private async filterOwnedIds(ids: string[], actor: ScopedActor): Promise<string[]> {
    const scope = resolveScope(actor);
    const where: FindOptionsWhere<LeadEntity> = { id: In(ids) };
    if (!isAllScope(scope)) {
      where.userId = scope.ownerId;
    }
    const rows = await this.leadRepo.find({ where, select: ['id'] });
    return rows.map((r) => r.id);
  }

  private ownerCriteria(id: string, scope: ActorScope): FindOptionsWhere<LeadEntity> {
    return isAllScope(scope) ? { id } : { id, userId: scope.ownerId };
  }
}