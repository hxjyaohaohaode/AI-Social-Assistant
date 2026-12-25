import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { OperationLogEntity, OperationType, OperationStatus } from '../entities/operation-log.entity';

/**
 * 矩阵模块操作日志子服务
 *
 * 职责：
 *   - 写入操作日志（writeOperationLog）
 *   - 查询操作日志（getOperationLogs）
 *
 * 设计意图：从 MatrixService 中拆分"操作日志"相关逻辑，便于其他子 Service
 *           （账号、健康检查、OAuth 等）按需注入并写入日志，避免主 Service 成为"上帝类"。
 *
 * 容错策略：日志写入失败不影响主业务流程，仅记录 warn 日志。
 */
@Injectable()
export class MatrixOperationLogService {
  private readonly logger = new Logger(MatrixOperationLogService.name);

  constructor(
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepo: Repository<OperationLogEntity>,
  ) {}

  /**
   * 写入操作日志
   *
   * 设计意图：日志写入失败不影响主业务流程，仅记录 warn 日志。
   */
  async writeOperationLog(
    account: PlatformAccountEntity,
    operationType: OperationType,
    status: OperationStatus,
    detail: string,
    operatorId?: string,
  ): Promise<void> {
    try {
      const log = this.operationLogRepo.create({
        accountId: account.id,
        accountNickname: account.displayName || account.platformUsername || account.platformUserId || account.id,
        platform: account.platform,
        operationType,
        status,
        detail,
        operatorId: operatorId || account.createdBy || 'system',
      });
      await this.operationLogRepo.save(log);
    } catch (error) {
      this.logger.warn(`写入操作日志失败: ${(error as Error).message}`);
    }
  }

  /**
   * 真实的操作日志查询。
   * 替换原查询 accountRepo 冒充日志的实现，按 createdAt DESC 排序，支持分页与 accountId 过滤。
   * 返回字段与前端 AccountOperationLog 接口完全一致。
   */
  async getOperationLogs(
    page = 1,
    limit = 20,
    accountId?: string,
  ): Promise<{ items: OperationLogEntity[]; total: number }> {
    try {
      const qb = this.operationLogRepo.createQueryBuilder('log');
      if (accountId) {
        qb.andWhere('log.accountId = :accountId', { accountId });
      }
      qb.orderBy('log.createdAt', 'DESC')
        .skip((page - 1) * limit)
        .take(limit);
      const [items, total] = await qb.getManyAndCount();
      return { items, total };
    } catch (error) {
      this.logger.error(`获取操作日志失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
