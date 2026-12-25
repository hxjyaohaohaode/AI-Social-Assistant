import { ForbiddenException } from '@nestjs/common';
import { TopicPlannerService } from './topic-planner.service';
import { TopicEntity } from './topic.entity';

/**
 * 2026-08-23 IDOR 回归：updateStatus/remove 必须校验 TopicEntity.userId 归属，
 * 非 owner 一律 403，super_admin 旁路。
 */
describe('TopicPlannerService - ownership', () => {
    let service: TopicPlannerService;
    let topicRepo: { findOne: jest.Mock; save: jest.Mock; remove: jest.Mock };

    const owner = { id: 'user-1', roleCodes: [] as string[] };
    const attacker = { id: 'attacker', roleCodes: [] as string[] };
    const superAdmin = { id: 'admin', roleCodes: ['super_admin'] };

    const topicOf = () =>
        ({ id: 't-1', userId: owner.id, status: 'draft' }) as TopicEntity;

    beforeEach(() => {
        topicRepo = {
            findOne: jest.fn(),
            save: jest.fn(async (x) => x),
            remove: jest.fn(async () => undefined),
        };
        service = new TopicPlannerService(
            topicRepo as never,
            {} as never,
            {} as never,
        );
    });

    it('非 owner 更新选题状态 → 403', async () => {
        topicRepo.findOne.mockResolvedValue(topicOf());
        await expect(
            service.updateStatus('t-1', { status: 'approved' } as never, attacker),
        ).rejects.toThrow(ForbiddenException);
    });

    it('非 owner 删除选题 → 403', async () => {
        topicRepo.findOne.mockResolvedValue(topicOf());
        await expect(service.remove('t-1', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('owner 更新/删除成功；super_admin 旁路', async () => {
        const t1 = topicOf();
        topicRepo.findOne.mockResolvedValue(t1);
        await service.updateStatus('t-1', { status: 'approved' } as never, owner);
        expect(t1.status).toBe('approved');

        topicRepo.findOne.mockResolvedValue(topicOf());
        await expect(service.remove('t-1', superAdmin)).resolves.toBeUndefined();

        topicRepo.findOne.mockResolvedValue(topicOf());
        await expect(service.updateStatus('t-1', { status: 'archived' } as never, superAdmin)).resolves.toHaveProperty(
            'status',
            'archived',
        );
    });
});
