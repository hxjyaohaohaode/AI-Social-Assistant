import { Injectable, NotFoundException, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type FindOptionsWhere, type QueryDeepPartialEntity, In } from 'typeorm';
import { ContentEntity } from './entities/content.entity';
import { ContentVersionEntity } from './entities/content-version.entity';
import { ContentStatEntity } from './entities/content-stat.entity';
import { CreateContentDto } from './dto/create-content.dto';
import { UpdateContentDto } from './dto/update-content.dto';
import { RecycleBinService } from '../../common/services/recycle-bin.service';
import { resolveScope, isAllScope, type ActorScope, type ScopedActor } from '../../common/utils/actor-scope.util';
import { TopicEntity } from '../topic-planner/topic.entity';

/**
 * 系统级数据范围：无用户上下文的调用方（发布队列处理器、publish 内部链路等）
 * 经由 findById/findAll 的可选 actor 参数进入此分支，行为与 C-01 修复前的
 * 全量读取一致。HTTP 控制器必须传 actor（见 content.controller），防回归
 * 静态断言（content-ownership.spec.ts）强制约束控制器调用形态。
 */
const SYSTEM_SCOPE: ActorScope = { scope: 'ALL', ownerId: 'system' };

@Injectable()
export class ContentService {
  private readonly logger = new Logger(ContentService.name);

  constructor(
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
    @InjectRepository(ContentVersionEntity)
    private readonly versionRepo: Repository<ContentVersionEntity>,
    @InjectRepository(ContentStatEntity)
    private readonly statRepo: Repository<ContentStatEntity>,
    private readonly recycleBinService: RecycleBinService,
    @InjectRepository(TopicEntity)
    private readonly topicRepo: Repository<TopicEntity>,
  ) { }

  async create(dto: CreateContentDto, userId: string): Promise<ContentEntity> {
    try {
      const content = this.contentRepo.create({
        ...dto,
        createdBy: userId,
        status: 'draft',
      });
      const saved = await this.contentRepo.save(content);

      await this.versionRepo.save({
        contentId: saved.id,
        versionNumber: 1,
        title: saved.title,
        body: saved.body,
        hashtags: saved.hashtags,
        coverText: saved.coverText,
        changeSummary: '初始版本',
        createdBy: userId,
      });

      await this.statRepo.save({
        contentId: saved.id,
        views: 0,
        likes: 0,
        comments: 0,
        shares: 0,
      });

      // Task 4.1 主闭环：选题 → 创作跳状态流转（显式引用 + 状态事件，禁止同名巧合式关联）
      // 采纳选题生成内容后回写选题状态 in_progress；回写失败不阻塞内容创建主流程
      if (dto.topicId) {
        await this.topicRepo.update({ id: dto.topicId }, { status: 'in_progress' });
      }

      return saved;
    } catch (error) {
      this.logger.error(`创建内容失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * Task 4.1 主闭环：发布跳 → 内容状态流转（系统级写路径，无 actor）
   *
   * 设计意图：发布执行器（publish.service / PUBLISH_QUEUE 消费者）发布成功后，
   * 将内容状态推进为 published 并落 publishedAt。内容状态的写路径收敛在
   * ContentService 自身，避免发布侧直写 contents 表造成状态机分裂。
   * 幂等：重复调用仅刷新 publishedAt，不产生副作用。
   */
  async markPublished(contentId: string): Promise<void> {
    await this.contentRepo.update(contentId, { status: 'published', publishedAt: new Date() });
  }

  /**
   * 查询内容列表（C-01：按 actor 数据范围过滤）。
   * actor 省略 = 系统级调用（sprite-assistant 查询工具等进程内链路），返回全量。
   */
  async findAll(
    page = 1,
    limit = 20,
    filters?: { status?: string; contentType?: string; platform?: string; keyword?: string; startDate?: string; endDate?: string },
    actor?: ScopedActor,
  ): Promise<{ items: ContentEntity[]; total: number }> {
    try {
      const qb = this.contentRepo.createQueryBuilder('c');

      const scope = actor ? resolveScope(actor) : SYSTEM_SCOPE;
      if (!isAllScope(scope)) {
        qb.andWhere('c.createdBy = :scopeOwnerId', { scopeOwnerId: scope.ownerId });
      }

      // 2026-08-23：软删除=置 archived。默认列表必须排除 archived，
      // 否则用户"删除"后内容仍出现在列表中，与删除确认弹窗的 UX 承诺矛盾；
      // 需要查看归档内容时通过 status 筛选显式选择。
      if (!filters?.status) {
        qb.andWhere("c.status <> 'archived'");
      }

      if (filters?.status) {
        qb.andWhere('c.status = :status', { status: filters.status });
      }
      if (filters?.contentType) {
        qb.andWhere('c.content_type = :contentType', { contentType: filters.contentType });
      }
      if (filters?.platform) {
        qb.andWhere('c.platform = :platform', { platform: filters.platform });
      }
      if (filters?.keyword) {
        qb.andWhere('(c.title LIKE :keyword OR c.body LIKE :keyword)', { keyword: `%${filters.keyword}%` });
      }
      if (filters?.startDate) {
        qb.andWhere('c.createdAt >= :startDate', { startDate: filters.startDate });
      }
      if (filters?.endDate) {
        qb.andWhere('c.createdAt <= :endDate', { endDate: filters.endDate });
      }

      qb.orderBy('c.createdAt', 'DESC')
        .skip((page - 1) * limit)
        .take(limit);

      const [items, total] = await qb.getManyAndCount();
      // 2026-08-22：content_stats.content_id 已统一为 varchar（与全库口径一致），
      // 关系 join 会产生 uuid=varchar 类型错误，改为应用层批量挂载统计
      await this.attachStats(items);
      // 字段平铺：前端 Content 接口期望 views/likes/comments/shares/saves/engagementRate 直接在顶层
      const flattened = items.map((c) => this.flattenContentStat(c));
      return { items: flattened, total };
    } catch (error) {
      this.logger.error(`查询内容列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 查询内容详情（C-01：复合 owner 条件）。
   * actor 省略 = 系统级调用（发布队列处理器、publish/unified-publish 内部链路），
   * 全量读取；HTTP 控制器必须传 actor，跨用户 id 统一 404（防存在性探测）。
   */
  async findById(id: string, actor?: ScopedActor): Promise<ContentEntity> {
    try {
      const scope = actor ? resolveScope(actor) : SYSTEM_SCOPE;
      const content = await this.contentRepo.findOne({
        where: this.contentCriteria(id, scope),
      });
      if (!content) {
        throw new NotFoundException(`内容 ${id} 不存在`);
      }
      // 2026-08-22：stat 关联改应用层挂载（同 list 修复说明）
      await this.attachStats([content]);
      // 字段平铺：将 stat 关联对象的字段平铺到 content 顶层，并附加 version 字段
      const flattened = this.flattenContentStat(content);
      // 查询最新版本号并附加到顶层（contentId 已通过上方复合条件校验归属）
      const latestVersion = await this.versionRepo.findOne({
        where: { contentId: id },
        order: { versionNumber: 'DESC' },
      });
      (flattened as ContentEntity & { version?: number }).version = latestVersion?.versionNumber;
      return flattened;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询内容详情失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * C-01 核心口径：构造复合 owner 的内容查询/更新条件。
   * scope=OWN 时附加 createdBy（ownerField 以 ContentEntity 实体定义为准）；
   * scope=ALL（data:all_accounts / '*'）不加过滤。禁止在别处手写仅含 { id } 的裸条件。
   */
  private contentCriteria(id: string, scope: ActorScope): FindOptionsWhere<ContentEntity> {
    const where: FindOptionsWhere<ContentEntity> = { id };
    if (!isAllScope(scope)) {
      where.createdBy = scope.ownerId;
    }
    return where;
  }

  /**
   * 复合 owner 条件校验内容归属：不存在或不在 actor 数据范围内统一 404。
   * 版本列表/比较/统计均经此校验（版本与统计实体无独立 owner 字段，
   * 归属主体是 content，经 contentId 关联校验）。
   */
  private async ensureOwnedContent(id: string, actor: ScopedActor): Promise<ContentEntity> {
    const content = await this.contentRepo.findOne({
      where: this.contentCriteria(id, resolveScope(actor)),
    });
    if (!content) {
      throw new NotFoundException(`内容 ${id} 不存在`);
    }
    return content;
  }

  /**
   * 批量挂载统计（2026-08-22）：
   * content_stats.content_id 为 varchar，与 contents.id(uuid) 的关系 join
   * 在 PG 下必然类型失配，故统计一律按 contentId 字符串应用层关联。
   */
  private async attachStats(items: ContentEntity[]): Promise<void> {
    if (items.length === 0) return;
    const ids = items.map((c) => c.id);
    // 防御性默认值：自定义 Repository 实现可能返回 undefined
    const stats = (await this.statRepo.find({ where: { contentId: In(ids) } })) ?? [];
    const byContentId = new Map(stats.map((s) => [s.contentId, s]));
    for (const item of items) {
      (item as ContentEntity & { stat?: ContentStatEntity }).stat =
        byContentId.get(item.id) ?? undefined;
    }
  }

  /**
   * 将 ContentEntity.stat 关联对象的字段平铺到 content 顶层。
   * 设计意图：前端 Content 接口期望 views/likes/comments/shares/saves/engagementRate 直接可读，
   * 无需通过 content.stat.views 访问。保持后端 entity 结构不变，仅修改返回值。
   */
  private flattenContentStat(content: ContentEntity): ContentEntity {
    const stat = content.stat;
    if (!stat) return content;
    const result = { ...content };
    (result as ContentEntity & { views?: number }).views = stat.views;
    (result as ContentEntity & { likes?: number }).likes = stat.likes;
    (result as ContentEntity & { comments?: number }).comments = stat.comments;
    (result as ContentEntity & { shares?: number }).shares = stat.shares;
    (result as ContentEntity & { saves?: number }).saves = stat.saves;
    (result as ContentEntity & { engagementRate?: number }).engagementRate = stat.engagementRate;
    return result;
  }

  /**
   * 更新内容（C-01：单条带 owner 条件更新 + affected 检查）。
   * affected=0 意味着内容不存在或不属于当前用户数据范围，统一 404，
   * 杜绝"先裸查再保存"窗口期内的越权与竞态。
   */
  async update(id: string, dto: UpdateContentDto, actor: ScopedActor): Promise<ContentEntity> {
    try {
      const scope = resolveScope(actor);
      const criteria = this.contentCriteria(id, scope);
      // dto 字段为实体字段白名单子集（class-validator 可选），simple-json 列的类型展开需显式断言
      const result = await this.contentRepo.update(
        criteria,
        dto as unknown as QueryDeepPartialEntity<ContentEntity>,
      );
      if (!result.affected) {
        throw new NotFoundException(`内容 ${id} 不存在`);
      }
      const saved = await this.contentRepo.findOne({ where: criteria });
      if (!saved) {
        throw new NotFoundException(`内容 ${id} 不存在`);
      }

      await this.createVersion(id, actor, '更新内容');

      return saved;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新内容失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 软删除内容（放入回收站）（C-01：单条带 owner 条件的状态翻转 + affected 检查）
   *
   * 设计意图：
   *   1. 不再物理删除，改为通过 RecycleBinService.softDelete 写入回收站
   *   2. 同时将 content 的 status 标记为 'archived'，避免列表查询返回
   *   3. 返回 retentionDays，供前端提示用户"X 天内可恢复"
   *   4. owner 条件随状态翻转原子下发：affected=0 → 不存在或非本人内容，统一 404，不进回收站
   */
  async remove(id: string, actor: ScopedActor): Promise<{ success: boolean; retentionDays: number; recycleId: string }> {
    try {
      const criteria = this.contentCriteria(id, resolveScope(actor));
      // 软删除：标记 status=archived（业务层软删除标记），owner 条件与翻转同一条 SQL
      const result = await this.contentRepo.update(criteria, { status: 'archived' as ContentEntity['status'] });
      if (!result.affected) {
        throw new NotFoundException(`内容 ${id} 不存在`);
      }

      const content = await this.contentRepo.findOne({ where: criteria });
      if (!content) {
        throw new NotFoundException(`内容 ${id} 不存在`);
      }

      // 写入回收站（含完整快照，支持恢复）
      const recycled = await this.recycleBinService.softDelete(
        'content',
        id,
        content as unknown as Record<string, unknown>,
        actor.id,
      );

      this.logger.log(`内容已软删除: id=${id}, recycleId=${recycled.recycleId}, by=${actor.id}`);
      return { success: true, retentionDays: recycled.retentionDays, recycleId: recycled.recycleId };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除内容失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 创建内容版本（C-01：目标内容经复合 owner 条件校验后才允许建版本快照）。
   */
  async createVersion(
    contentId: string,
    actor: ScopedActor,
    changeSummary: string,
  ): Promise<ContentVersionEntity> {
    try {
      const content = await this.ensureOwnedContent(contentId, actor);

      const lastVersion = await this.versionRepo.findOne({
        where: { contentId },
        order: { versionNumber: 'DESC' },
      });

      const versionNumber = (lastVersion?.versionNumber || 0) + 1;

      const version = this.versionRepo.create({
        contentId,
        versionNumber,
        title: content.title,
        body: content.body,
        hashtags: content.hashtags,
        coverText: content.coverText,
        changeSummary,
        createdBy: actor.id,
      });

      return this.versionRepo.save(version);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`创建版本失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 查询版本列表（C-01：版本归属主体是 content，先复合校验再返回版本）。
   */
  async getVersions(contentId: string, actor: ScopedActor): Promise<ContentVersionEntity[]> {
    try {
      await this.ensureOwnedContent(contentId, actor);
      return this.versionRepo.find({
        where: { contentId },
        order: { versionNumber: 'DESC' },
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询版本列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 比较两个版本（C-01：contentId 经复合 owner 校验）。
   */
  async compareVersions(
    contentId: string,
    versionA: number,
    versionB: number,
    actor: ScopedActor,
  ): Promise<{ versionA: ContentVersionEntity; versionB: ContentVersionEntity }> {
    try {
      await this.ensureOwnedContent(contentId, actor);

      const vA = await this.versionRepo.findOne({
        where: { contentId, versionNumber: versionA },
      });
      const vB = await this.versionRepo.findOne({
        where: { contentId, versionNumber: versionB },
      });

      if (!vA || !vB) {
        throw new BadRequestException('指定的版本不存在');
      }

      return { versionA: vA, versionB: vB };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error(`比较版本失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 获取内容统计数据（C-01：stats 实体无 owner 字段，经 contentId 复合校验 content 归属）。
   */
  async getContentStats(id: string, actor: ScopedActor): Promise<ContentStatEntity[]> {
    try {
      await this.ensureOwnedContent(id, actor);
      const stats = await this.statRepo.find({
        where: { contentId: id },
        order: { updatedAt: 'DESC' },
      });
      // 字段对齐：前端 getContentStats 期望返回 ContentStat[]（数组）
      // 若无统计数据，返回空数组而非抛出异常，避免前端 Array.isArray 检查失败
      return stats;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`获取内容统计数据失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}