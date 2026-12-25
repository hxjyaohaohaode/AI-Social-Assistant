/**
 * 通用回收站服务 — 跨业务实体的软删除/恢复/清理中心
 *
 * 设计意图：
 *   1. 与现有 AssetRecycleService 并存：AssetRecycleService 专注素材场景（含文件清理），
 *      本服务提供通用能力（不涉及业务文件，仅维护回收站记录）
 *   2. softDelete：将实体快照写入 recycle_bin 表，并标记 status=in_recycle_bin
 *   3. restore：标记 status=restored，记录 restoredAt/restoredBy，返回 originalData 供业务层回写
 *   4. permanentDelete：标记 status=permanently_deleted（保留记录用于审计，不物理删除）
 *   5. list：分页查询回收站，支持按 entityType 筛选
 *   6. getExpiredItems：查询已过期项（供定时任务调用）
 *
 * 与业务层的关系：
 *   - 业务层调用 softDelete 后，自行将业务实体的 deletedAt 字段置为当前时间（软删除标记）
 *   - 业务层调用 restore 后，根据返回的 originalData 回写业务实体（清除 deletedAt）
 *   - 业务层调用 permanentDelete 前，应先清理业务侧资源（如文件、关联表）
 *
 * 信息时效：截至 2026-07-19
 */
import { Injectable, Logger, NotFoundException, BadRequestException, ForbiddenException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere, LessThan, QueryFailedError } from 'typeorm';
import { RecycleBinEntity } from '../entities/recycle-bin.entity';
import {
  DEFAULT_RECYCLE_BIN_RETENTION_DAYS,
  resolveRetentionDays,
} from '../../config/recycle-bin.config';

/**
 * 回收站操作者身份（2026-08-22 越权修复）。
 *
 * - id：操作者用户 ID（来自 JWT）
 * - roleCodes：操作者角色代码数组（JwtStrategy 注入），用于 super_admin 旁路判定
 */
export interface RecycleBinActor {
  id: string;
  roleCodes?: string[];
}

/** 回收站列表查询参数 */
export interface RecycleBinQuery {
  userId?: string;
  entityType?: string;
  status?: 'in_recycle_bin' | 'restored' | 'permanently_deleted';
  page?: number;
  pageSize?: number;
}

/** 回收站列表查询结果 */
export interface RecycleBinListResult {
  items: RecycleBinEntity[];
  total: number;
  page: number;
  pageSize: number;
}

/** 软删除返回结果 */
export interface SoftDeleteResult {
  recycleId: string;
  expireAt: Date;
  retentionDays: number;
}

/** 恢复返回结果 */
export interface RestoreResult {
  recycleId: string;
  entityType: string;
  entityId: string;
  originalData: Record<string, unknown>;
  restoredAt: Date;
}

@Injectable()
export class RecycleBinService {
  private readonly logger = new Logger(RecycleBinService.name);

  constructor(
    @InjectRepository(RecycleBinEntity)
    private readonly recycleRepo: Repository<RecycleBinEntity>,
  ) {}

  /**
   * 软删除：将实体快照写入回收站
   * @param entityType 实体类型（如 'content' / 'lead' / 'topic'）
   * @param entityId 实体 ID
   * @param originalData 实体删除前的完整快照
   * @param userId 操作者用户 ID（即 deletedBy）
   * @param retentionDays 保留天数（默认 30，可选 15/30）
   * @returns 回收站记录 ID + 过期时间 + 实际保留天数
   */
  async softDelete(
    entityType: string,
    entityId: string,
    originalData: Record<string, unknown>,
    userId: string,
    retentionDays: number = DEFAULT_RECYCLE_BIN_RETENTION_DAYS,
  ): Promise<SoftDeleteResult> {
    try {
      const validDays = resolveRetentionDays(retentionDays);
      const now = new Date();
      const expireAt = new Date(now.getTime() + validDays * 24 * 60 * 60 * 1000);

      // 防重复：同一 entityId 已在回收站中时拒绝再次软删除
      const existing = await this.recycleRepo.findOne({
        where: { entityId, status: 'in_recycle_bin' },
      });
      if (existing) {
        throw new BadRequestException(
          `实体 ${entityType}:${entityId} 已在回收站中（recycleId=${existing.id}）`,
        );
      }

      const record = this.recycleRepo.create({
        userId,
        entityType,
        entityId,
        originalData,
        deletedAt: now,
        expireAt,
        restorable: true,
        restoredAt: null,
        restoredBy: null,
        status: 'in_recycle_bin',
      });
      const saved = await this.recycleRepo.save(record);

      this.logger.log(
        `软删除: type=${entityType}, id=${entityId}, recycleId=${saved.id}, expireAt=${expireAt.toISOString()}`,
      );

      return {
        recycleId: saved.id,
        expireAt,
        retentionDays: validDays,
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      // TOCTOU 兜底（2026-08-23 P2）：并发软删除命中部分唯一索引
      // UQ_recycle_bin_entity_in_bin（23505 unique_violation）时，
      // 转为语义化的 409 Conflict，避免裸 500
      if (
        error instanceof QueryFailedError &&
        (error as QueryFailedError & { code?: string }).code === '23505'
      ) {
        throw new ConflictException(
          `实体 ${entityType}:${entityId} 已在回收站中（并发写入被唯一索引拦截）`,
        );
      }
      this.logger.error(
        `软删除失败 [type=${entityType} id=${entityId}]: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * 恢复：标记 status=restored，返回 originalData 供业务层回写
   *
   * 越权修复（2026-08-22）：仅记录所有者或 super_admin 可恢复他人记录，
   * 防止任意登录用户读取/恢复他人 originalData 快照。
   *
   * @param recycleId 回收站记录 ID
   * @param actor 操作者身份
   */
  async restore(recycleId: string, actor: RecycleBinActor): Promise<RestoreResult> {
    try {
      const record = await this.recycleRepo.findOne({
        where: { id: recycleId },
      });
      if (!record) {
        throw new NotFoundException(`回收站记录不存在: ${recycleId}`);
      }
      this.assertCanAccess(record, actor);
      if (record.status !== 'in_recycle_bin') {
        throw new BadRequestException(
          `记录状态非 in_recycle_bin，无法恢复（当前状态: ${record.status}）`,
        );
      }
      if (!record.restorable) {
        throw new BadRequestException(`该记录不可恢复: ${recycleId}`);
      }

      const restoredAt = new Date();
      record.status = 'restored';
      record.restoredAt = restoredAt;
      record.restoredBy = actor.id;
      await this.recycleRepo.save(record);

      this.logger.log(
        `恢复: recycleId=${recycleId}, type=${record.entityType}, id=${record.entityId}, by=${actor.id}`,
      );

      return {
        recycleId: record.id,
        entityType: record.entityType,
        entityId: record.entityId,
        originalData: record.originalData,
        restoredAt,
      };
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(
        `恢复失败 [recycleId=${recycleId}]: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * 彻底删除：标记 status=permanently_deleted（保留记录用于审计）
   *
   * 越权修复（2026-08-22）：仅记录所有者或 super_admin 可彻底删除。
   *
   * @param recycleId 回收站记录 ID
   * @param actor 操作者身份
   */
  async permanentDelete(recycleId: string, actor: RecycleBinActor): Promise<{ success: boolean }> {
    try {
      const record = await this.recycleRepo.findOne({
        where: { id: recycleId },
      });
      if (!record) {
        throw new NotFoundException(`回收站记录不存在: ${recycleId}`);
      }
      this.assertCanAccess(record, actor);

      record.status = 'permanently_deleted';
      await this.recycleRepo.save(record);

      this.logger.log(`彻底删除: recycleId=${recycleId}, type=${record.entityType}, id=${record.entityId}`);
      return { success: true };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(
        `彻底删除失败 [recycleId=${recycleId}]: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * 查询回收站列表（分页 + 多维筛选）
   *
   * 越权修复（2026-08-22）：非 super_admin 强制只能看到自己的记录，
   * 防止通过列表接口枚举他人 originalData 快照。
   *
   * @param query 查询参数
   * @param actor 操作者身份
   */
  async list(query: RecycleBinQuery, actor?: RecycleBinActor): Promise<RecycleBinListResult> {
    try {
      const page = Math.max(1, query.page ?? 1);
      const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));

      const where: FindOptionsWhere<RecycleBinEntity> = {};
      if (query.userId) where.userId = query.userId;
      if (query.entityType) where.entityType = query.entityType;

      // 非 super_admin：无论传入什么 userId 参数，一律锁定为本人记录
      if (!this.isSuperAdmin(actor)) {
        where.userId = actor?.id ?? '__none__';
      }

      if (query.status) where.status = query.status;
      else where.status = 'in_recycle_bin'; // 默认只查在回收站中的

      const [items, total] = await this.recycleRepo.findAndCount({
        where,
        order: { deletedAt: 'DESC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });

      return { items, total, page, pageSize };
    } catch (error) {
      this.logger.error(`查询回收站列表失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 查询已过期项（供定时任务清理）
   * @param now 当前时间（默认 new Date()）
   * @param limit 单次查询上限（避免一次拉取过多）
   */
  async getExpiredItems(
    now: Date = new Date(),
    limit: number = 500,
  ): Promise<RecycleBinEntity[]> {
    try {
      return this.recycleRepo.find({
        where: {
          expireAt: LessThan(now),
          status: 'in_recycle_bin',
        },
        take: limit,
        order: { expireAt: 'ASC' },
      });
    } catch (error) {
      this.logger.error(`查询过期项失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 清理所有已过期项（标记为 permanently_deleted）
   * @returns 清理数量
   */
  async clearExpired(): Promise<{ cleared: number }> {
    try {
      const expired = await this.getExpiredItems();
      let cleared = 0;
      for (const item of expired) {
        try {
          item.status = 'permanently_deleted';
          await this.recycleRepo.save(item);
          cleared++;
        } catch (error) {
          this.logger.warn(
            `清理过期项失败 [recycleId=${item.id}]: ${(error as Error).message}`,
          );
        }
      }
      this.logger.log(`已清理过期回收站记录: ${cleared}/${expired.length}`);
      return { cleared };
    } catch (error) {
      this.logger.error(`清理过期项失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 获取单条记录（供业务层查询 originalData）。
   *
   * 2026-08-22 越权加固：提供 actor 时执行归属断言（仅所有者或 super_admin），
   * 防止未来暴露端点时形成 IDOR 地雷。
   */
  async getById(recycleId: string, actor?: RecycleBinActor): Promise<RecycleBinEntity> {
    const record = await this.recycleRepo.findOne({
      where: { id: recycleId },
    });
    if (!record) {
      throw new NotFoundException(`回收站记录不存在: ${recycleId}`);
    }
    if (actor) {
      this.assertCanAccess(record, actor);
    }
    return record;
  }

  /**
   * 归属校验：仅记录所有者或 super_admin 可操作该记录（2026-08-22 越权修复）。
   * 记录缺少 userId 时（历史脏数据）保守起见仅允许 super_admin。
   */
  private assertCanAccess(record: RecycleBinEntity, actor: RecycleBinActor): void {
    if (this.isSuperAdmin(actor)) return;
    if (!record.userId || record.userId !== actor?.id) {
      this.logger.warn(
        `回收站越权拦截: actor=${actor?.id ?? 'unknown'} 尝试操作他人记录 recycleId=${record.id} owner=${record.userId ?? 'null'}`,
      );
      throw new ForbiddenException('无权操作他人的回收站记录');
    }
  }

  private isSuperAdmin(actor?: RecycleBinActor): boolean {
    return Array.isArray(actor?.roleCodes) && actor.roleCodes.includes('super_admin');
  }
}
