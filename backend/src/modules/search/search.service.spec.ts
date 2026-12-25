import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { SearchService } from './search.service';
import { ContentEntity } from '../content/entities/content.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { CollectedContentEntity } from '../collection/entities/collected-content.entity';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';

/**
 * C-01 数据所有权强制：全局搜索 owner 范围限定测试（Task 1.3）
 * 搜索横跨内容 / 平台账号 / 采集内容三个子域，逐一断言查询附加 owner 过滤。
 */

const USER_A = 'user-a';

function actor(id: string, permissions: string[] = ['data:own_accounts']): AuthenticatedUser {
  return {
    id,
    email: `${id}@test.local`,
    roleCodes: ['creator'],
    permissions,
    userRoles: [],
    roles: ['创作者'],
    username: id,
  };
}

function qbMock() {
  const qb = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  };
  return qb;
}

describe('SearchService 数据所有权（C-01）', () => {
  let service: SearchService;
  let contentRepo: { createQueryBuilder: jest.Mock };
  let accountRepo: { createQueryBuilder: jest.Mock };
  let collectedRepo: { createQueryBuilder: jest.Mock };

  beforeEach(() => {
    contentRepo = { createQueryBuilder: jest.fn(() => qbMock()) };
    accountRepo = { createQueryBuilder: jest.fn(() => qbMock()) };
    collectedRepo = { createQueryBuilder: jest.fn(() => qbMock()) };
    service = new SearchService(
      contentRepo as unknown as Repository<ContentEntity>,
      accountRepo as unknown as Repository<PlatformAccountEntity>,
      collectedRepo as unknown as Repository<CollectedContentEntity>,
    );
  });

  it('普通用户：content 子域追加 created_by = owner 过滤', async () => {
    const qb = qbMock();
    contentRepo.createQueryBuilder.mockReturnValue(qb);

    await service.search('关键词', undefined, 1, 20, actor(USER_A));

    expect(qb.andWhere).toHaveBeenCalledWith('c.created_by = :scopeOwnerId', { scopeOwnerId: USER_A });
  });

  it('普通用户：account 子域追加 created_by = owner 过滤', async () => {
    const qb = qbMock();
    accountRepo.createQueryBuilder.mockReturnValue(qb);

    await service.search('关键词', 'account', 1, 20, actor(USER_A));

    expect(qb.andWhere).toHaveBeenCalledWith('a.created_by = :scopeOwnerId', { scopeOwnerId: USER_A });
  });

  it('普通用户：collected 子域经采集任务间接归属（join collection_tasks.created_by）', async () => {
    const qb = qbMock();
    collectedRepo.createQueryBuilder.mockReturnValue(qb);

    await service.search('关键词', 'collected', 1, 20, actor(USER_A));

    expect(qb.leftJoin).toHaveBeenCalled();
    expect(qb.andWhere).toHaveBeenCalledWith('t.created_by = :scopeOwnerId', { scopeOwnerId: USER_A });
  });

  it('管理员（data:all_accounts）：三个子域均不追加 owner 过滤（ALL 分支）', async () => {
    const cqb = qbMock();
    const aqb = qbMock();
    const ccb = qbMock();
    contentRepo.createQueryBuilder.mockReturnValue(cqb);
    accountRepo.createQueryBuilder.mockReturnValue(aqb);
    collectedRepo.createQueryBuilder.mockReturnValue(ccb);

    await service.search('关键词', undefined, 1, 20, actor('admin-1', ['*']));

    for (const qb of [cqb, aqb, ccb]) {
      const ownerCalls = qb.andWhere.mock.calls.filter((c) => String(c[0]).includes('scopeOwnerId'));
      expect(ownerCalls).toHaveLength(0);
    }
  });

  it('关键词分组（Brackets）：LIKE 的 OR 分组与 owner 过滤并存且不破坏语义', async () => {
    const qb = qbMock();
    contentRepo.createQueryBuilder.mockReturnValue(qb);

    await service.search('关键词', 'content', 1, 20, actor(USER_A));

    // where 收到 Brackets（分组 OR），owner 条件走 andWhere（AND 优先级正确）
    expect(qb.where).toHaveBeenCalledTimes(1);
    expect(qb.andWhere).toHaveBeenCalledWith('c.created_by = :scopeOwnerId', { scopeOwnerId: USER_A });
  });

  it('空关键词：直接 400，不触达任何仓储', async () => {
    await expect(service.search('  ', undefined, 1, 20, actor(USER_A))).rejects.toThrow(BadRequestException);
    expect(contentRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(accountRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(collectedRepo.createQueryBuilder).not.toHaveBeenCalled();
  });
});