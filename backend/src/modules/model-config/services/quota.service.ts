/**
 * 配额管理服务
 *
 * 设计意图：
 *   管理 ModelQuotaEntity 的 CRUD 和配额检查。
 *   支持月度和日度配额周期，按调用次数或 Token 数计量。
 *   当配额超限时根据 stopOnExceed 决定是否停止服务。
 *
 *   配额优先级（从高到低）：
 *     1. 用户级 + 模型级（最具体）
 *     2. 用户级 + Provider 级
 *     3. 全局 + 模型级
 *     4. 全局 + Provider 级（最宽泛）
 *
 * 信息时效：截至 2026-07-15
 */
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, FindOptionsWhere } from 'typeorm';
import { ModelQuotaEntity, QuotaPeriod, QuotaUnit } from '../entities/model-quota.entity';
import { CreateQuotaDto, UpdateQuotaDto } from '../dto/model-config.dto';

/** 配额检查结果 */
export interface QuotaCheckResult {
  allowed: boolean;
  quota: ModelQuotaEntity | null;
  usedPercentage: number;
  remaining: number;
  reason: string;
}

@Injectable()
export class QuotaService {
  private readonly logger = new Logger(QuotaService.name);

  constructor(
    @InjectRepository(ModelQuotaEntity)
    private readonly repo: Repository<ModelQuotaEntity>,
  ) {}

  /** 获取所有配额配置 */
  async findAll(): Promise<ModelQuotaEntity[]> {
    try {
      return await this.repo.find({ order: { createdAt: 'DESC' } });
    } catch (error) {
      this.logger.error(`查询所有配额失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 根据 ID 查询配额 */
  async findById(id: string): Promise<ModelQuotaEntity> {
    try {
      const entity = await this.repo.findOne({ where: { id } });
      if (!entity) {
        throw new NotFoundException(`配额 ${id} 不存在`);
      }
      return entity;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询配额失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 查找匹配的配额（按优先级从高到低）
   * 设计意图：返回最具体的配额配置
   * 优先级：用户+模型 > 用户+Provider > 全局+模型 > 全局+Provider
   */
  async findMatchingQuota(
    providerKey: string,
    model?: string,
    userId?: string,
  ): Promise<ModelQuotaEntity | null> {
    try {
      const conditions: FindOptionsWhere<ModelQuotaEntity>[] = [];

      // 1. 用户级 + 模型级（最具体）
      if (model && userId) {
        conditions.push({ providerKey, model, userId });
      }
      // 2. 用户级 + Provider 级
      if (userId) {
        conditions.push({ providerKey, model: IsNull(), userId });
      }
      // 3. 全局 + 模型级
      if (model) {
        conditions.push({ providerKey, model, userId: IsNull() });
      }
      // 4. 全局 + Provider 级（最宽泛）
      conditions.push({ providerKey, model: IsNull(), userId: IsNull() });

      for (const cond of conditions) {
        const entity = await this.repo.findOne({ where: cond });
        if (!entity) continue;
        // 读取时惰性滚动（2026-08-23 P2）：过期配额立即开启新周期并清零用量，
        // 消除"过期后仍 allowed=true（reason=配额已过期，待重置）"的永久态
        await this.rollPeriodIfExpired(entity);
        if (this.isQuotaActive(entity)) {
          return entity;
        }
      }
      return null;
    } catch (error) {
      this.logger.error(`查找匹配配额失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 创建配额 */
  async create(dto: CreateQuotaDto): Promise<ModelQuotaEntity> {
    try {
      const now = new Date();
      const periodEnd = this.calculatePeriodEnd(now, dto.periodType as QuotaPeriod || 'monthly');

      const entity = this.repo.create({
        providerKey: dto.providerKey,
        model: dto.model || null,
        userId: dto.userId || null,
        periodType: (dto.periodType as QuotaPeriod) || 'monthly',
        quotaLimit: dto.quotaLimit,
        usedAmount: 0,
        quotaUnit: (dto.quotaUnit as QuotaUnit) || 'calls',
        periodStart: now,
        periodEnd,
        stopOnExceed: dto.stopOnExceed ?? true,
        remindOnExceed: dto.remindOnExceed ?? true,
        remindThreshold: dto.remindThreshold ?? 80,
      });
      return await this.repo.save(entity);
    } catch (error) {
      this.logger.error(`创建配额失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 更新配额 */
  async update(id: string, dto: UpdateQuotaDto): Promise<ModelQuotaEntity> {
    try {
      const entity = await this.findById(id);
      if (dto.quotaLimit !== undefined) entity.quotaLimit = dto.quotaLimit;
      if (dto.usedAmount !== undefined) entity.usedAmount = dto.usedAmount;
      if (dto.stopOnExceed !== undefined) entity.stopOnExceed = dto.stopOnExceed;
      if (dto.remindOnExceed !== undefined) entity.remindOnExceed = dto.remindOnExceed;
      if (dto.remindThreshold !== undefined) entity.remindThreshold = dto.remindThreshold;
      return await this.repo.save(entity);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新配额失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 删除配额 */
  async delete(id: string): Promise<void> {
    try {
      const entity = await this.findById(id);
      await this.repo.remove(entity);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除配额失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 检查配额是否允许调用
   * 设计意图：超配额且 stopOnExceed=true 时拒绝
   */
  async checkQuota(
    providerKey: string,
    model?: string,
    userId?: string,
  ): Promise<QuotaCheckResult> {
    try {
      const quota = await this.findMatchingQuota(providerKey, model, userId);
      if (!quota) {
        return { allowed: true, quota: null, usedPercentage: 0, remaining: Infinity, reason: '无配额限制' };
      }

      if (!this.isQuotaActive(quota)) {
        return { allowed: true, quota, usedPercentage: 0, remaining: Infinity, reason: '配额已过期，待重置' };
      }

      const usedPercentage = quota.quotaLimit > 0 ? (quota.usedAmount / quota.quotaLimit) * 100 : 0;
      const remaining = Math.max(0, quota.quotaLimit - quota.usedAmount);

      if (quota.usedAmount >= quota.quotaLimit) {
        if (quota.stopOnExceed) {
          return { allowed: false, quota, usedPercentage: 100, remaining: 0, reason: '配额已超限且配置为停止服务' };
        }
        return { allowed: true, quota, usedPercentage, remaining: 0, reason: '配额已超限但允许继续调用' };
      }

      if (usedPercentage >= quota.remindThreshold && quota.remindOnExceed) {
        return { 
          allowed: true, quota, usedPercentage: Math.round(usedPercentage * 100) / 100, 
          remaining, reason: `配额已使用 ${Math.round(usedPercentage)}%，接近上限` 
        };
      }

      return { allowed: true, quota, usedPercentage: Math.round(usedPercentage * 100) / 100, remaining, reason: '配额正常' };
    } catch (error) {
      this.logger.error(`检查配额失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 增加配额使用量 */
  async incrementUsage(
    providerKey: string,
    model: string | undefined,
    userId: string | undefined,
    amount: number,
  ): Promise<void> {
    try {
      const quota = await this.findMatchingQuota(providerKey, model, userId);
      if (!quota) return;

      quota.usedAmount += amount;
      await this.repo.save(quota);

      if (quota.usedAmount >= quota.quotaLimit && quota.stopOnExceed) {
        this.logger.warn(`Provider ${providerKey} 配额已超限，服务已停止`);
      } else if (quota.usedAmount / quota.quotaLimit >= quota.remindThreshold / 100 && quota.remindOnExceed) {
        this.logger.warn(`Provider ${providerKey} 配额已使用 ${Math.round((quota.usedAmount / quota.quotaLimit) * 100)}%`);
      }
    } catch (error) {
      this.logger.error(`增加配额使用量失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 检查配额周期是否有效 */
  private isQuotaActive(quota: ModelQuotaEntity): boolean {
    const now = new Date();
    return now >= quota.periodStart && now <= quota.periodEnd;
  }

  /**
   * 惰性滚动周期（2026-08-23 P2）：now ≥ periodEnd 时重置用量并开启新周期（写回）。
   *
   * 设计意图：此前过期配额会永久停留在 checkQuota 的
   * "配额已过期，待重置" 分支（allowed=true 且 usedAmount 不清零），
   * 直到人工干预。现于读取路径惰性续期，写回失败仅告警不阻断调用。
   */
  private async rollPeriodIfExpired(quota: ModelQuotaEntity): Promise<void> {
    const now = new Date();
    if (now < quota.periodEnd) return;

    quota.usedAmount = 0;
    quota.periodStart = now;
    quota.periodEnd = this.calculatePeriodEnd(now, quota.periodType);
    try {
      await this.repo.save(quota);
      this.logger.log(
        `配额周期已惰性滚动: id=${quota.id}, provider=${quota.providerKey}, 新周期至 ${quota.periodEnd.toISOString()}`,
      );
    } catch (error) {
      // 写回失败不阻断本次判定：内存态已滚动，下次读取重试写回
      this.logger.error(
        `配额周期滚动写回失败: id=${quota.id}, ${(error as Error).message}`,
      );
    }
  }

  /** 计算周期结束时间 */
  private calculatePeriodEnd(start: Date, period: QuotaPeriod): Date {
    const end = new Date(start);
    if (period === 'daily') {
      end.setDate(end.getDate() + 1);
    } else {
      end.setMonth(end.getMonth() + 1);
    }
    return end;
  }
}
