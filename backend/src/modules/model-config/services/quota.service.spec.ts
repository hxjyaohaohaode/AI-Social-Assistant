/**
 * QuotaService 惰性周期滚动单测（2026-08-23 P2）。
 *
 * 修复背景：过期配额此前永久停留在 checkQuota 的"配额已过期，待重置"
 * 分支（allowed=true 且 usedAmount 不清零）。现读取路径惰性滚动：
 * now ≥ periodEnd 即重置 usage 并开启新周期（写回）。
 */
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ModelQuotaEntity } from '../entities/model-quota.entity';
import { QuotaService } from './quota.service';

function makeQuota(overrides: Partial<ModelQuotaEntity> = {}): ModelQuotaEntity {
  const now = new Date();
  return {
    id: 'quota-1',
    providerKey: 'deepseek',
    model: null,
    userId: null,
    periodType: 'monthly',
    quotaLimit: 1000,
    usedAmount: 999,
    quotaUnit: 'calls',
    periodStart: new Date(now.getFullYear(), now.getMonth() - 2, 1),
    // 已过期：periodEnd = 上个月
    periodEnd: new Date(now.getFullYear(), now.getMonth() - 1, 1),
    stopOnExceed: true,
    remindOnExceed: true,
    remindThreshold: 80,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as ModelQuotaEntity;
}

describe('QuotaService 惰性周期滚动（P2）', () => {
  let service: QuotaService;
  let repo: { findOne: jest.Mock; save: jest.Mock };

  beforeEach(async () => {
    repo = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn(async (q) => q),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        QuotaService,
        { provide: getRepositoryToken(ModelQuotaEntity), useValue: repo },
      ],
    }).compile();
    service = moduleRef.get(QuotaService);
  });

  it('过期配额读取即滚动：用量清零 + 新周期写回，checkQuota 恢复 allowed', async () => {
    const expired = makeQuota();
    repo.findOne.mockResolvedValue(expired);

    const result = await service.checkQuota('deepseek');

    expect(repo.save).toHaveBeenCalledTimes(1);
    const savedArg = repo.save.mock.calls[0][0] as ModelQuotaEntity;
    expect(savedArg.usedAmount).toBe(0);
    expect(savedArg.periodStart.getTime()).toBeGreaterThanOrEqual(Date.now() - 1000);
    expect(savedArg.periodEnd.getTime()).toBeGreaterThan(savedArg.periodStart.getTime());

    expect(result.allowed).toBe(true);
    // 不再返回"配额已过期，待重置"的永久态
    expect(result.reason).not.toContain('已过期');
  });

  it('未过期配额不滚动、不写回', async () => {
    const active = makeQuota({
      usedAmount: 10,
      periodStart: new Date(Date.now() - 60 * 60 * 1000),
      periodEnd: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    repo.findOne.mockResolvedValue(active);

    await service.checkQuota('deepseek');

    expect(repo.save).not.toHaveBeenCalled();
  });

  it('incrementUsage 前同样惰性滚动（新周期内计数从零开始）', async () => {
    const expired = makeQuota({ usedAmount: 1000 });
    repo.findOne.mockResolvedValue(expired);

    await service.incrementUsage('deepseek', undefined, undefined, 5);

    expect(repo.save).toHaveBeenCalled();
    const lastSave = repo.save.mock.calls[repo.save.mock.calls.length - 1][0] as ModelQuotaEntity;
    expect(lastSave.usedAmount).toBe(5);
  });
});
