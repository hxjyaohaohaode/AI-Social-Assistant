import { ForbiddenException } from '@nestjs/common';
import { FollowupTaskManagerService } from './services/followup-task-manager.service';
import { FollowupTaskEntity } from './entities/followup-task.entity';

/**
 * 2026-08-23 IDOR 回归（归属锚点：FollowupTaskEntity.assignedTo）：
 * - 非 owner/未被指派人读改任务一律 403
 * - super_admin 旁路
 * - API 创建未显式指派时默认 assignedTo=creatorId
 */
describe('FollowupTaskManagerService - ownership', () => {
    let service: FollowupTaskManagerService;
    let taskRepo: {
        create: jest.Mock;
        save: jest.Mock;
        findOne: jest.Mock;
    };

    const owner = { id: 'user-1', roleCodes: [] as string[] };
    const attacker = { id: 'attacker', roleCodes: [] as string[] };
    const superAdmin = { id: 'admin', roleCodes: ['super_admin'] };

    const taskOf = (assignedTo: string | null = owner.id) =>
        ({ id: 'ft-1', title: 'demo', status: 'pending', assignedTo }) as FollowupTaskEntity;

    beforeEach(() => {
        taskRepo = {
            create: jest.fn((x) => x),
            save: jest.fn(async (x) => x),
            findOne: jest.fn(),
        };
        service = new FollowupTaskManagerService(
            taskRepo as never,
            {} as never,
            {} as never,
            undefined,
        );
    });

    it('非被指派人读取任务 → 403', async () => {
        taskRepo.findOne.mockResolvedValue(taskOf());
        await expect(service.getTask('ft-1', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('非被指派人更新任务 → 403', async () => {
        taskRepo.findOne.mockResolvedValue(taskOf());
        await expect(service.updateTask('ft-1', { title: 'x' } as never, attacker)).rejects.toThrow(
            ForbiddenException,
        );
    });

    it('非被指派人完成任务/取消任务 → 403', async () => {
        taskRepo.findOne.mockResolvedValue(taskOf());
        await expect(service.completeTask('ft-1', undefined, attacker)).rejects.toThrow(ForbiddenException);
        taskRepo.findOne.mockResolvedValue(taskOf());
        await expect(service.cancelTask('ft-1', undefined, attacker)).rejects.toThrow(ForbiddenException);
    });

    it('owner 可操作；super_admin 旁路', async () => {
        const t = taskOf();
        taskRepo.findOne.mockResolvedValue(t);
        await expect(service.getTask('ft-1', owner)).resolves.toBe(t);

        taskRepo.findOne.mockResolvedValue(taskOf());
        await expect(service.cancelTask('ft-1', undefined, superAdmin)).resolves.toHaveProperty(
            'status',
            'cancelled',
        );
    });

    it('createTask 未显式指派时默认 assignedTo=creatorId', () => {
        service.createTask(
            { leadId: 'l1', title: 'follow up' } as never,
            owner.id,
        );
        expect(taskRepo.create).toHaveBeenCalledWith(
            expect.objectContaining({ assignedTo: owner.id }),
        );
    });
});
