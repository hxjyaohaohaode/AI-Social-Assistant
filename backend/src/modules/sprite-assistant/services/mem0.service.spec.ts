import { Mem0Service } from './mem0.service';
import { SpriteMemoryEntity } from '../entities/sprite-memory.entity';

/**
 * 2026-08-23 IDOR 回归：update/delete/updateMemory/forgetMemory 必须复合 userId，
 * 非 owner 操作等同资源不存在（null/false），owner 正常读写。
 */
describe('Mem0Service - ownership', () => {
    let service: Mem0Service;
    let memoryRepo: {
        create: jest.Mock;
        save: jest.Mock;
        findOne: jest.Mock;
        delete: jest.Mock;
    };

    const mine = { id: 'm-1', userId: 'user-1', content: 'old' } as SpriteMemoryEntity;

    beforeEach(() => {
        memoryRepo = {
            create: jest.fn((x) => x),
            save: jest.fn(async (x) => x),
            findOne: jest.fn(),
            delete: jest.fn(async () => ({ affected: 1 })),
        };
        service = new Mem0Service(memoryRepo as never);
    });

    it('非 owner 更新记忆 → 返回 null（视为不存在）', async () => {
        memoryRepo.findOne.mockResolvedValue(null);
        await expect(service.update('attacker', 'm-1', 'hack')).resolves.toBeNull();
    });

    it('非 owner 删除记忆 → false，且删除条件必须带 userId', async () => {
        memoryRepo.delete.mockResolvedValue({ affected: 0 });
        await expect(service.delete('attacker', 'm-1')).resolves.toBe(false);
        expect(memoryRepo.delete).toHaveBeenCalledWith({ id: 'm-1', userId: 'attacker' });
    });

    it('owner 更新成功', async () => {
        memoryRepo.findOne.mockResolvedValue(mine);
        const updated = await service.update('user-1', 'm-1', 'new content');
        expect(updated?.content).toBe('new content');
    });

    it('forgetMemory 复合 userId 条件', async () => {
        memoryRepo.delete.mockResolvedValue({ affected: 1 });
        await expect(service.forgetMemory('user-1', 'm-1')).resolves.toBe(true);
        expect(memoryRepo.delete).toHaveBeenCalledWith({ id: 'm-1', userId: 'user-1' });
    });
});
