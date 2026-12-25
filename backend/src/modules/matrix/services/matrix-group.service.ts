import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { AccountGroupEntity } from '../entities/account-group.entity';

/**
 * 分组查询结果：在 AccountGroupEntity 基础上附加 accountCount（组内账号数）。
 * 修复2：前端 AccountGroup.accountIds 改为 accountCount，后端通过聚合查询返回。
 */
export type GroupWithAccountCount = AccountGroupEntity & { accountCount: number };

/**
 * 矩阵分组管理子服务
 *
 * 职责：
 *   - 分组 CRUD（createGroup / findAllGroups / findGroupById / updateGroup / removeGroup）
 *   - 批量分配账号到分组（assignAccountsToGroup）
 *
 * 设计意图：从 MatrixService 中拆分"分组管理"相关逻辑，主 Service 仅负责协调。
 * findAllGroups 通过 GROUP BY 聚合查询避免 N+1 问题。
 */
@Injectable()
export class MatrixGroupService {
  private readonly logger = new Logger(MatrixGroupService.name);

  constructor(
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    @InjectRepository(AccountGroupEntity)
    private readonly groupRepo: Repository<AccountGroupEntity>,
  ) {}

  async createGroup(
    data: Partial<AccountGroupEntity>,
    userId: string,
  ): Promise<AccountGroupEntity> {
    try {
      const group = this.groupRepo.create({ ...data, createdBy: userId });
      return this.groupRepo.save(group);
    } catch (error) {
      this.logger.error(`创建分组失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 修复2：查询分组列表时聚合统计每个分组的账号数量。
   * 通过两步查询避免在 entity 上新增 @OneToMany 关系（最小改动），
   * 第二步用一条 GROUP BY 查询批量取回所有分组的账号计数，无 N+1 问题。
   */
  async findAllGroups(
    page = 1,
    limit = 50,
  ): Promise<{ items: GroupWithAccountCount[]; total: number }> {
    try {
      const [groups, total] = await this.groupRepo.findAndCount({
        skip: (page - 1) * limit,
        take: limit,
        order: { createdAt: 'DESC' },
      });
      if (groups.length === 0) {
        return { items: [], total };
      }
      const groupIds = groups.map((g) => g.id);
      const counts = await this.accountRepo
        .createQueryBuilder('a')
        .select('a.groupId', 'groupId')
        .addSelect('COUNT(a.id)', 'count')
        .where('a.groupId IN (:...groupIds)', { groupIds })
        .groupBy('a.groupId')
        .getRawMany<{ groupId: string; count: string }>();
      const countMap = new Map<string, number>();
      for (const c of counts) {
        countMap.set(c.groupId, Number(c.count));
      }
      const items = groups.map((g) => ({
        ...g,
        accountCount: countMap.get(g.id) || 0,
      }));
      return { items, total };
    } catch (error) {
      this.logger.error(`查询账号组列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async findGroupById(id: string): Promise<AccountGroupEntity> {
    try {
      const group = await this.groupRepo.findOne({ where: { id } });
      if (!group) throw new NotFoundException(`账号组 ${id} 不存在`);
      return group;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询账号组失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async updateGroup(id: string, data: { name?: string; description?: string }): Promise<AccountGroupEntity> {
    try {
      const group = await this.groupRepo.findOne({ where: { id } });
      if (!group) throw new NotFoundException(`账号组 ${id} 不存在`);
      if (data.name !== undefined) group.name = data.name;
      if (data.description !== undefined) group.description = data.description;
      await this.groupRepo.save(group);
      this.logger.log(`账号组已更新: ${id}`);
      return group;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新账号组失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async removeGroup(id: string): Promise<void> {
    try {
      const group = await this.groupRepo.findOne({ where: { id } });
      if (!group) {
        throw new NotFoundException(`分组 ${id} 不存在`);
      }
      await this.groupRepo.remove(group);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除分组失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 修复2：批量分配账号到指定分组。
   * 设计意图：通过单条 UPDATE 语句设置 groupId，避免逐条保存的性能开销。
   */
  async assignAccountsToGroup(
    groupId: string,
    accountIds: string[],
  ): Promise<{ assigned: number; groupId: string }> {
    try {
      const group = await this.groupRepo.findOne({ where: { id: groupId } });
      if (!group) throw new NotFoundException(`账号组 ${groupId} 不存在`);
      if (!accountIds || accountIds.length === 0) {
        return { assigned: 0, groupId };
      }
      const result = await this.accountRepo
        .createQueryBuilder()
        .update()
        .set({ groupId })
        .where('id IN (:...accountIds)', { accountIds })
        .execute();
      return { assigned: result.affected || 0, groupId };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`批量分配账号到分组失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
