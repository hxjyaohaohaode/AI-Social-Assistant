import { ForbiddenException } from '@nestjs/common';
import { CollectionService } from './services/collection.service';
import { CollectionTaskEntity } from './entities/collection-task.entity';

/**
 * 2026-08-23 IDOR / mass assignment 回归：
 * - update/remove/execute 非 owner 一律 403
 * - 更新走白名单，createdBy/lastRunAt 等服务端字段不可被客户端载荷覆盖
 */
describe('CollectionService - ownership & whitelist', () => {
    let service: CollectionService;
    let taskRepo: {
        create: jest.Mock;
        save: jest.Mock;
        findOne: jest.Mock;
        findAndCount: jest.Mock;
        remove: jest.Mock;
    };

    const owner = { id: 'user-1', roleCodes: [] as string[] };
    const attacker = { id: 'attacker', roleCodes: [] as string[] };

    const taskOf = () =>
        ({
            id: 'task-1',
            name: 'demo',
            platform: 'douyin',
            taskType: 'keyword',
            config: { keyword: 'ai' },
            isEnabled: true,
            createdBy: owner.id,
        }) as unknown as CollectionTaskEntity;

    beforeEach(() => {
        taskRepo = {
            create: jest.fn((x) => x),
            save: jest.fn(async (x) => x),
            findOne: jest.fn(),
            findAndCount: jest.fn(async () => [[], 0]),
            remove: jest.fn(async () => undefined),
        };
        service = new CollectionService(
            taskRepo as never,
            {} as never,
            {} as never,
            {} as never,
        );
    });

    it('非 owner 更新采集任务 → 403', async () => {
        taskRepo.findOne.mockResolvedValue(taskOf());
        await expect(service.updateTask('task-1', { name: 'x' } as never, attacker)).rejects.toThrow(
            ForbiddenException,
        );
    });

    it('非 owner 删除采集任务 → 403', async () => {
        taskRepo.findOne.mockResolvedValue(taskOf());
        await expect(service.removeTask('task-1', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('非 owner 执行采集任务 → 403', async () => {
        taskRepo.findOne.mockResolvedValue(taskOf());
        await expect(service.executeCollection('task-1', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('owner 更新成功且白名单生效：createdBy/lastRunAt 不被载荷覆盖', async () => {
        const task = taskOf();
        taskRepo.findOne.mockResolvedValue(task);
        await service.updateTask(
            'task-1',
            {
                name: 'renamed',
                // 恶意载荷：尝试改归属与服务端字段
                createdBy: attacker.id,
                lastRunAt: new Date('2000-01-01'),
            } as never,
            owner,
        );
        expect(task.name).toBe('renamed');
        expect(task.createdBy).toBe(owner.id);
        expect(task.lastRunAt).toBeUndefined();
    });

    it('createTask 白名单：createdBy 恒为当前用户', async () => {
        const created = await service.createTask(
            { name: 'n', platform: 'douyin', taskType: 'keyword', config: {}, createdBy: attacker.id } as never,
            owner.id,
        );
        expect(created.createdBy).toBe(owner.id);
    });
});
