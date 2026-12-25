import { Injectable, NotFoundException, Logger, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CollectionTaskEntity } from '../entities/collection-task.entity';
import { CollectedContentEntity } from '../entities/collected-content.entity';
import { CozeClientService } from './coze-client.service';
import { NotificationService } from '../../notification/notification.service';

interface CozeContentItem {
  platformContentId: string;
  authorId?: string;
  authorName?: string;
  authorAvatar?: string;
  title?: string;
  description?: string;
  coverUrl?: string;
  mediaUrls?: string[];
  mediaType?: 'image' | 'video' | 'mixed';
  duration?: number;
  metrics?: Record<string, unknown>;
  tags?: string[];
  topics?: string[];
  publishTime?: string;
}

const VIRAL_THRESHOLDS: Record<string, { field: string; min: number }> = {
  douyin: { field: 'likes', min: 10000 },
  xiaohongshu: { field: 'likes', min: 5000 },
  wechat_channel: { field: 'likes', min: 5000 },
};

@Injectable()
export class CollectionService {
  private readonly logger = new Logger(CollectionService.name);

  constructor(
    @InjectRepository(CollectionTaskEntity)
    private readonly taskRepo: Repository<CollectionTaskEntity>,
    @InjectRepository(CollectedContentEntity)
    private readonly contentRepo: Repository<CollectedContentEntity>,
    private readonly cozeClient: CozeClientService,
    private readonly notificationService: NotificationService,
  ) { }

  /**
   * 2026-08-23 mass assignment / IDOR 修复：
   * - 创建/更新仅接受实体白名单字段（name/platform/taskType/config/cozeWorkflowId/
   *   scheduleCron/isEnabled/nextRunAt），id/createdBy/lastRunAt 等服务端字段不可由客户端写入；
   * - 按 :id 的读/改/删/执行全部复合 CollectionTaskEntity.createdBy 归属校验
   *   （super_admin 角色旁路），非 owner 一律 ForbiddenException。
   */
  private static readonly TASK_WRITABLE_FIELDS = [
    'name',
    'platform',
    'taskType',
    'config',
    'cozeWorkflowId',
    'scheduleCron',
    'isEnabled',
    'nextRunAt',
  ] as const;

  /** 执行器入参净化：剔除原型污染键，config 内部键不透传给 Coze 执行器 */
  private sanitizeExecutorConfig(config: Record<string, unknown>): Record<string, unknown> {
    const blocked = new Set(['__proto__', 'constructor', 'prototype']);
    const safe: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(config || {})) {
      if (!blocked.has(key)) safe[key] = value;
    }
    return safe;
  }

  private pickWritableFields(
    data: Record<string, unknown>,
  ): Partial<CollectionTaskEntity> {
    const picked: Record<string, unknown> = {};
    for (const field of CollectionService.TASK_WRITABLE_FIELDS) {
      if (data[field] !== undefined) picked[field] = data[field];
    }
    return picked as Partial<CollectionTaskEntity>;
  }

  private isSuperAdmin(actor?: { id: string; roleCodes?: string[] }): boolean {
    return !!actor?.roleCodes?.includes('super_admin');
  }

  private assertTaskOwnership(
    task: CollectionTaskEntity,
    actor?: { id: string; roleCodes?: string[] },
  ): void {
    if (!actor || this.isSuperAdmin(actor)) return;
    if (task.createdBy !== actor.id) {
      throw new ForbiddenException('无权操作他人的采集任务');
    }
  }

  async createTask(
    data: Partial<CollectionTaskEntity>,
    userId: string,
  ): Promise<CollectionTaskEntity> {
    try {
      const task = this.taskRepo.create({
        ...this.pickWritableFields(data as Record<string, unknown>),
        createdBy: userId,
      });
      return this.taskRepo.save(task);
    } catch (error) {
      this.logger.error(`创建采集任务失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async findAllTasks(
    page = 1,
    limit = 20,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<{ items: CollectionTaskEntity[]; total: number }> {
    try {
      const where: Record<string, unknown> = {};
      // 2026-08-23 IDOR 修复：非 super_admin 仅见本人任务
      if (actor && !this.isSuperAdmin(actor)) {
        where.createdBy = actor.id;
      }
      const [items, total] = await this.taskRepo.findAndCount({
        where,
        skip: (page - 1) * limit,
        take: limit,
        order: { createdAt: 'DESC' },
      });
      return { items, total };
    } catch (error) {
      this.logger.error(`查询采集任务列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async findTaskById(
    id: string,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<CollectionTaskEntity> {
    try {
      const task = await this.taskRepo.findOne({ where: { id } });
      if (!task) {
        throw new NotFoundException(`采集任务 ${id} 不存在`);
      }
      this.assertTaskOwnership(task, actor);
      return task;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询采集任务详情失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async updateTask(
    id: string,
    data: Partial<CollectionTaskEntity>,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<CollectionTaskEntity> {
    try {
      const task = await this.findTaskById(id, actor);
      // 白名单挑字段更新，禁止整体 Object.assign 透传客户端载荷
      Object.assign(task, this.pickWritableFields(data as Record<string, unknown>));
      return this.taskRepo.save(task);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新采集任务失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async removeTask(
    id: string,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<void> {
    try {
      const task = await this.findTaskById(id, actor);
      await this.taskRepo.remove(task);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除采集任务失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async executeCollection(
    taskId: string,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<Record<string, unknown>> {
    try {
      const task = await this.findTaskById(taskId, actor);
      if (!task.isEnabled) {
        throw new Error('采集任务已禁用');
      }

      if (!task.cozeWorkflowId) {
        this.logger.warn(`采集任务 ${taskId} 没有配置Coze工作流`);
        return { status: 'skipped', reason: 'no_workflow_configured' };
      }

      const result = await this.cozeClient.runWorkflow(
        task.cozeWorkflowId,
        this.sanitizeExecutorConfig(task.config),
      );

      task.lastRunAt = new Date();
      await this.taskRepo.save(task);

      const contentItems = this.parseCozeOutput(result);

      if (contentItems.length === 0) {
        return { status: 'success', collected: 0, alerts: 0 };
      }

      // 批量查询已存在的内容，避免N+1
      const platformIds = contentItems.map(item => item.platformContentId).filter(Boolean);
      const existingContents = platformIds.length > 0
        ? await this.contentRepo.find({
          where: platformIds.map(id => ({ platformContentId: id })),
        })
        : [];
      const existingMap = new Map(
        existingContents.map(c => [c.platformContentId, c]),
      );

      const toCreate: CollectedContentEntity[] = [];
      const toUpdate: CollectedContentEntity[] = [];
      let collected = 0;
      let alerts = 0;

      for (const item of contentItems) {
        try {
          const existing = existingMap.get(item.platformContentId);

          if (existing) {
            existing.metrics = item.metrics || existing.metrics;
            existing.title = item.title || existing.title;
            existing.description = item.description || existing.description;
            toUpdate.push(existing);
          } else {
            const entity = this.contentRepo.create({
              taskId: task.id,
              platform: task.platform,
              platformContentId: item.platformContentId,
              authorId: item.authorId,
              authorName: item.authorName,
              authorAvatar: item.authorAvatar,
              title: item.title,
              description: item.description,
              coverUrl: item.coverUrl,
              mediaUrls: item.mediaUrls,
              mediaType: item.mediaType,
              duration: item.duration,
              metrics: item.metrics || {},
              tags: item.tags,
              topics: item.topics,
              publishTime: item.publishTime ? new Date(item.publishTime) : undefined,
            });
            toCreate.push(entity);
          }

          collected++;

          if (this.isViralContent(task.platform, item.metrics || {})) {
            alerts++;
            await this.createViralAlert(task, item);
          }
        } catch (itemError) {
          this.logger.warn(`写入采集内容失败: ${(itemError as Error).message}, contentId: ${item.platformContentId}`);
        }
      }

      if (toUpdate.length > 0) {
        await this.contentRepo.save(toUpdate);
      }
      if (toCreate.length > 0) {
        await this.contentRepo.save(toCreate);
      }

      return { status: 'success', collected, alerts };
    } catch (error) {
      this.logger.error(`执行采集任务失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async getCollectedContents(
    taskId: string,
    page = 1,
    limit = 20,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<{ items: CollectedContentEntity[]; total: number }> {
    try {
      // 归属校验：先确认任务属于当前用户，再返回其采集内容
      await this.findTaskById(taskId, actor);
      const [items, total] = await this.contentRepo.findAndCount({
        where: { taskId },
        skip: (page - 1) * limit,
        take: limit,
        order: { collectedAt: 'DESC' },
      });
      return { items, total };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询采集内容失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  private parseCozeOutput(result: Record<string, unknown>): CozeContentItem[] {
    try {
      let outputData = result;

      if (typeof result.output === 'string') {
        outputData = JSON.parse(result.output);
      } else if (result.data && typeof result.data === 'object') {
        outputData = result.data as Record<string, unknown>;
      }

      if (Array.isArray(outputData)) {
        return outputData as CozeContentItem[];
      }

      if (outputData.items && Array.isArray(outputData.items)) {
        return outputData.items as CozeContentItem[];
      }

      if (outputData.contents && Array.isArray(outputData.contents)) {
        return outputData.contents as CozeContentItem[];
      }

      this.logger.warn('无法解析Coze工作流输出格式，尝试作为单条内容处理');
      return [outputData as unknown as CozeContentItem];
    } catch (error) {
      this.logger.error(`解析Coze输出失败: ${(error as Error).message}`);
      return [];
    }
  }

  private isViralContent(
    platform: string,
    metrics: Record<string, unknown>,
  ): boolean {
    const threshold = VIRAL_THRESHOLDS[platform];
    if (!threshold) return false;

    const value = Number(metrics[threshold.field]) || 0;
    return value >= threshold.min;
  }

  private async createViralAlert(
    task: CollectionTaskEntity,
    item: CozeContentItem,
  ): Promise<void> {
    try {
      if (task.createdBy) {
        await this.notificationService.create(
          task.createdBy,
          'anomaly',
          '发现爆款内容',
          `平台 ${task.platform} 发现爆款内容: ${item.title || item.platformContentId}`,
          {
            taskId: task.id,
            platform: task.platform,
            contentId: item.platformContentId,
            metrics: item.metrics,
          },
        );
      }
    } catch (error) {
      this.logger.error(`创建爆款告警失败: ${(error as Error).message}`);
    }
  }

  /**
   * 查询单条采集内容详情
   * 设计意图：供"采集→选题/创作"链路在前端拉取完整记录用于预填表单
   * 2026-08-23 IDOR 修复：actor 归属校验——内容必须属于本人任务（跨模块系统调用不传 actor 不受影响）
   */
  async findContentById(
    id: string,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<CollectedContentEntity> {
    try {
      const content = await this.contentRepo.findOne({ where: { id } });
      if (!content) {
        throw new NotFoundException(`采集内容 ${id} 不存在`);
      }
      if (actor && !this.isSuperAdmin(actor)) {
        const task = await this.taskRepo.findOne({ where: { id: content.taskId } });
        if (!task || task.createdBy !== actor.id) {
          throw new ForbiddenException('无权查看他人的采集内容');
        }
      }
      return content;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询采集内容详情失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async getResults(
    taskId?: string,
    platform?: string,
    page = 1,
    limit = 20,
    filters?: { keyword?: string; startDate?: string; endDate?: string },
  ): Promise<{ items: CollectedContentEntity[]; total: number }> {
    try {
      const qb = this.contentRepo.createQueryBuilder('cc');
      if (taskId) {
        qb.andWhere('cc.task_id = :taskId', { taskId });
      }
      if (platform) {
        qb.andWhere('cc.platform = :platform', { platform });
      }
      if (filters?.keyword) {
        qb.andWhere('(cc.title LIKE :keyword OR cc.description LIKE :keyword OR cc.authorName LIKE :keyword)', {
          keyword: `%${filters.keyword}%`,
        });
      }
      if (filters?.startDate) {
        qb.andWhere('cc.collectedAt >= :startDate', { startDate: new Date(filters.startDate) });
      }
      if (filters?.endDate) {
        qb.andWhere('cc.collectedAt <= :endDate', { endDate: new Date(filters.endDate) });
      }
      qb.orderBy('cc.collectedAt', 'DESC')
        .skip((page - 1) * limit)
        .take(limit);
      const [items, total] = await qb.getManyAndCount();
      return { items, total };
    } catch (error) {
      this.logger.error(`获取采集结果汇总失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async getTrend(
    days = 7,
  ): Promise<{ date: string; count: number }[]> {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      startDate.setHours(0, 0, 0, 0);

      const raw = await this.contentRepo
        .createQueryBuilder('c')
        .select("DATE(c.collectedAt)", 'date')
        .addSelect("COUNT(c.id)", 'count')
        .where('c.collectedAt >= :startDate', { startDate })
        .groupBy("DATE(c.collectedAt)")
        .orderBy("DATE(c.collectedAt)", 'ASC')
        .getRawMany();

      const dateMap = new Map(raw.map(r => [r.date, Number(r.count)]));
      const result: { date: string; count: number }[] = [];
      for (let i = 0; i < days; i++) {
        const d = new Date(startDate);
        d.setDate(d.getDate() + i);
        const dateStr = d.toISOString().split('T')[0];
        result.push({ date: dateStr, count: dateMap.get(dateStr) || 0 });
      }
      return result;
    } catch (error) {
      this.logger.error(`获取采集趋势数据失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async getSentimentSummary(taskId?: string): Promise<Record<string, unknown>> {
    try {
      const qb = this.contentRepo.createQueryBuilder('cc');
      if (taskId) {
        qb.andWhere('cc.task_id = :taskId', { taskId });
      }

      const total = await qb.getCount();

      const platformBreakdown = await this.contentRepo
        .createQueryBuilder('cc')
        .select('cc.platform', 'platform')
        .addSelect('COUNT(*)', 'count')
        .groupBy('cc.platform')
        .getRawMany();

      return {
        total,
        platformBreakdown,
      };
    } catch (error) {
      this.logger.error(`获取情感分析汇总失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
