import { ForbiddenException } from '@nestjs/common';
import { CompetitorMonitorService } from './services/competitor-monitor.service';
import { CompetitorAccountEntity } from './entities/competitor-account.entity';

/**
 * 2026-08-23 IDOR 回归（归属锚点：CompetitorAccountEntity.addedBy）：
 * 非 owner 对竞品的移除/抓取/分析一律 403，super_admin 旁路。
 */
describe('CompetitorMonitorService - ownership', () => {
    let service: CompetitorMonitorService;
    let accountRepo: { findOne: jest.Mock; softRemove: jest.Mock };
    let analysisRepo: { findAndCount: jest.Mock };

    const owner = { id: 'user-1', roleCodes: [] as string[] };
    const attacker = { id: 'attacker', roleCodes: [] as string[] };
    const superAdmin = { id: 'admin', roleCodes: ['super_admin'] };

    const competitorOf = () =>
        ({
            id: 'c-1',
            platform: 'douyin',
            accountId: 'ext-1',
            nickname: 'rival',
            addedBy: owner.id,
        }) as CompetitorAccountEntity;

    beforeEach(() => {
        accountRepo = {
            findOne: jest.fn(),
            softRemove: jest.fn(async () => undefined),
        };
        analysisRepo = { findAndCount: jest.fn(async () => [[], 0]) };
        service = new CompetitorMonitorService(
            accountRepo as never,
            {} as never,
            analysisRepo as never,
            {} as never,
            {} as never,
            {} as never,
            {} as never,
        );
    });

    it('非 owner 移除竞品 → 403', async () => {
        accountRepo.findOne.mockResolvedValue(competitorOf());
        await expect(service.removeCompetitor('c-1', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('非 owner 抓取竞品数据 → 403（归属校验先于平台适配器调用）', async () => {
        accountRepo.findOne.mockResolvedValue(competitorOf());
        await expect(service.crawlCompetitorData('c-1', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('非 owner 生成分析报告 → 403', async () => {
        accountRepo.findOne.mockResolvedValue(competitorOf());
        await expect(
            service.generateReport('c-1', 'strategy_reverse', attacker),
        ).rejects.toThrow(ForbiddenException);
    });

    it('非 owner 查询分析列表 → 403；owner 与 super_admin 通过', async () => {
        accountRepo.findOne.mockResolvedValue(competitorOf());
        await expect(service.listAnalyses('c-1', undefined, attacker)).rejects.toThrow(ForbiddenException);

        accountRepo.findOne.mockResolvedValue(competitorOf());
        await expect(service.listAnalyses('c-1', undefined, owner)).resolves.toEqual({
            items: [],
            total: 0,
        });

        accountRepo.findOne.mockResolvedValue(competitorOf());
        await expect(service.listAnalyses('c-1', undefined, superAdmin)).resolves.toEqual({
            items: [],
            total: 0,
        });
    });
});
