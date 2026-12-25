import { BadRequestException } from '@nestjs/common';
import { TrustService } from './trust.service';

/**
 * 2026-08-23 越权回归：信任等级配置必须 per-user 隔离并持久化到 system_settings，
 * 用户 A 的修改不得影响用户 B；非法等级值拒绝写入。
 */
describe('TrustService - per-user isolation', () => {
    let service: TrustService;
    let settingsRepo: { findOne: jest.Mock; upsert: jest.Mock };

    beforeEach(() => {
        settingsRepo = {
            findOne: jest.fn(async () => undefined),
            upsert: jest.fn(async () => undefined),
        };
        service = new TrustService({ get: () => undefined } as never, settingsRepo as never);
    });

    it('用户 A 更新配置不影响用户 B', async () => {
        await service.updateConfig('user-a', { levels: { delete: 'auto' } });
        const b = await service.getConfig('user-b');
        expect(b.levels.delete).toBe('always');
    });

    it('更新持久化到带 userId 的 settings key', async () => {
        const next = await service.updateConfig('user-a', { levels: { mutate: 'always' } });
        expect(settingsRepo.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                key: 'sprite_trust_config:user-a',
                value: JSON.stringify(next),
            }),
            ['key'],
        );
    });

    it('getConfig 从 DB 读取该用户的持久化配置', async () => {
        settingsRepo.findOne.mockResolvedValue({
            key: 'sprite_trust_config:user-a',
            value: JSON.stringify({ levels: { query: 'always' }, overrides: {} }),
        });
        const config = await service.getConfig('user-a');
        expect(config.levels.query).toBe('always');
    });

    it('check 按用户配置返回确认级别', async () => {
        await service.updateConfig('user-a', { levels: { query: 'always' } });
        const result = await service.check('user-a', 'query.statistics');
        expect(result.requiredLevel).toBe('always');
        expect(result.needsConfirmation).toBe(true);

        // 用户 B 未配置 → 默认 auto
        const other = await service.check('user-b', 'query.statistics');
        expect(other.needsConfirmation).toBe(false);
    });

    it('非法等级/类别 → 400', async () => {
        await expect(
            service.updateConfig('user-a', { levels: { delete: 'full' as never } }),
        ).rejects.toThrow(BadRequestException);
        await expect(
            service.updateConfig('user-a', { levels: { hacker: 'auto' } as never }),
        ).rejects.toThrow(BadRequestException);
    });
});
