import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets } from 'typeorm';
import { ContentEntity } from '../content/entities/content.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { CollectedContentEntity } from '../collection/entities/collected-content.entity';
import { CollectionTaskEntity } from '../collection/entities/collection-task.entity';
import { resolveScope, isAllScope, type ScopedActor } from '../../common/utils/actor-scope.util';

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    @InjectRepository(CollectedContentEntity)
    private readonly collectedRepo: Repository<CollectedContentEntity>,
  ) {}

  /** LIKE 通配符转义：% _ \ 前置反斜杠（配合 SQL 中 ESCAPE '\\' 使用） */
  private escapeLikeWildcard(input: string): string {
    return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  }

  /**
   * 全局搜索（C-01：全部子域查询限定在 actor 数据范围内）。
   *
   * 归属口径（以实体定义为准）：
   * - content：contents.created_by
   * - account：platform_accounts.created_by
   * - collected：collected_contents 无独立 owner 字段，经 task_id
   *   → collection_tasks.created_by 间接归属（join 过滤）
   * 管理员（data:all_accounts / '*'）走 ALL 分支不加过滤。
   * 关键词 OR 条件统一用 Brackets 分组，确保与 owner 条件 AND 的优先级正确。
   */
  async search(
    keyword: string,
    type: string | undefined,
    page: number,
    limit: number,
    actor: ScopedActor,
  ): Promise<Record<string, unknown>> {
    if (!keyword || keyword.trim().length === 0) {
      throw new BadRequestException('搜索关键词不能为空');
    }

    const trimmed = keyword.trim();
    // LIKE 元字符转义（2026-08-23 P2）：% _ \ 会被当作通配符，
    // 用户输入 "%%" 可触发全表模糊匹配；统一转义并声明 ESCAPE '\'
    const likePattern = `%${this.escapeLikeWildcard(trimmed)}%`;
    const skip = (page - 1) * limit;

    const scope = resolveScope(actor);
    const ownOnly = !isAllScope(scope);
    const results: Record<string, unknown> = {};

    if (!type || type === 'content') {
      const qb = this.contentRepo
        .createQueryBuilder('c')
        .where(
          new Brackets((sub) => {
            sub.where("c.title LIKE :kw ESCAPE '\\'", { kw: likePattern })
              .orWhere("c.body LIKE :kw ESCAPE '\\'", { kw: likePattern });
          }),
        )
        .orderBy('c.createdAt', 'DESC')
        .skip(skip)
        .take(limit);
      if (ownOnly) {
        qb.andWhere('c.created_by = :scopeOwnerId', { scopeOwnerId: scope.ownerId });
      }
      const [items, total] = await qb.getManyAndCount();
      results['content'] = { items, total };
    }

    if (!type || type === 'account') {
      const qb = this.accountRepo
        .createQueryBuilder('a')
        .where(
          new Brackets((sub) => {
            sub.where("a.platform_username LIKE :kw ESCAPE '\\'", { kw: likePattern })
              .orWhere("a.display_name LIKE :kw ESCAPE '\\'", { kw: likePattern });
          }),
        )
        .orderBy('a.createdAt', 'DESC')
        .skip(skip)
        .take(limit);
      if (ownOnly) {
        qb.andWhere('a.created_by = :scopeOwnerId', { scopeOwnerId: scope.ownerId });
      }
      const [items, total] = await qb.getManyAndCount();
      results['account'] = { items, total };
    }

    if (!type || type === 'collected') {
      const qb = this.collectedRepo
        .createQueryBuilder('cc')
        .where(
          new Brackets((sub) => {
            sub.where("cc.title LIKE :kw ESCAPE '\\'", { kw: likePattern })
              .orWhere("cc.description LIKE :kw ESCAPE '\\'", { kw: likePattern })
              .orWhere("cc.author_name LIKE :kw ESCAPE '\\'", { kw: likePattern });
          }),
        )
        .orderBy('cc.collectedAt', 'DESC')
        .skip(skip)
        .take(limit);
      if (ownOnly) {
        // collected_contents 无 owner 字段：经采集任务归属间接限定（task_id → collection_tasks.created_by）
        qb.leftJoin(CollectionTaskEntity, 't', 't.id = cc.task_id')
          .andWhere('t.created_by = :scopeOwnerId', { scopeOwnerId: scope.ownerId });
      }
      const [items, total] = await qb.getManyAndCount();
      results['collected'] = { items, total };
    }

    return results;
  }
}