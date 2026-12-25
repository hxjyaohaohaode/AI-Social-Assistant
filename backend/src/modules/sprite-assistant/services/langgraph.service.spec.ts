import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { LangGraphService } from './langgraph.service';
import type { SpriteWorkflowEntity } from '../entities/sprite-workflow.entity';

/**
 * LangGraphService /workflow/:taskId 端点归属校验测试 — Task 3.5（移交问题修复）
 *
 * 设计意图：
 *   修复前 GET/POST /sprite-assistant/workflow/:taskId 系列端点仅凭 taskId
 *   即可读取/取消/驱动他人工作流（IDOR，Task 1.4 范围外发现移交本任务）。
 *   修复后三个端点先经 assertTaskOwnership 以 DB 复合条件
 *   WHERE task_id=? AND user_id=? 校验归属，非 owner 或不存在统一 404。
 *
 * 覆盖场景（三态 + 防探测）：
 *   1. owner：归属校验通过（不抛）
 *   2. 非 owner：NotFoundException（404）
 *   3. 不存在：NotFoundException（404）
 *   4. 防探测：两种失败返回同一句式异常（仅 taskId 回显不同）
 *   5. WHERE 复合条件：校验查询必须同时携带 taskId 与 userId（缺一不可）
 *
 * 信息时效：截至 2026-08-14
 */

const OWNER_ID = 'user-a';
const ATTACKER_ID = 'user-b';

/** 构造持久化行形态的工作流实体 */
function buildRow(taskId: string, userId: string): SpriteWorkflowEntity {
    return {
        id: 'row-id',
        userId,
        taskId,
        taskType: 'test',
        input: '输入',
        nodes: [],
        currentNode: null,
        status: 'pending',
        errorMessage: null,
        result: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    } as unknown as SpriteWorkflowEntity;
}

/** 组装被测服务：记录 findOne 调用条件的轻量仓库桩 */
function buildService(rows: SpriteWorkflowEntity[]): { service: LangGraphService; findCalls: Array<Record<string, unknown>> } {
    const findCalls: Array<Record<string, unknown>> = [];
    const repo = {
        findOne: async (options: { where: Record<string, unknown> }): Promise<SpriteWorkflowEntity | null> => {
            findCalls.push(options.where);
            return (
                rows.find(
                    (r) =>
                        r.taskId === options.where.taskId &&
                        r.userId === options.where.userId,
                ) ?? null
            );
        },
    } as unknown as Repository<SpriteWorkflowEntity>;
    const service = new LangGraphService(repo);
    return { service, findCalls };
}

describe('LangGraphService assertTaskOwnership（/workflow/:taskId IDOR 修复）', () => {
    it('owner：归属校验通过（不抛）', async () => {
        const { service } = buildService([buildRow('task-1', OWNER_ID)]);
        await expect(service.assertTaskOwnership('task-1', OWNER_ID)).resolves.toBeUndefined();
    });

    it('非 owner：抛 NotFoundException', async () => {
        const { service } = buildService([buildRow('task-1', OWNER_ID)]);
        await expect(service.assertTaskOwnership('task-1', ATTACKER_ID)).rejects.toThrow(NotFoundException);
    });

    it('不存在的 taskId：抛 NotFoundException', async () => {
        const { service } = buildService([buildRow('task-1', OWNER_ID)]);
        await expect(service.assertTaskOwnership('task-not-exist', OWNER_ID)).rejects.toThrow(NotFoundException);
    });

    it('防存在性探测：非 owner 与不存在返回同一句式（仅 id 回显不同）', async () => {
        const { service } = buildService([buildRow('task-1', OWNER_ID)]);
        const notOwnerError = await captureAsyncError(service.assertTaskOwnership('task-1', ATTACKER_ID));
        const notFoundError = await captureAsyncError(service.assertTaskOwnership('task-other', OWNER_ID));
        expect(notOwnerError).toBeInstanceOf(NotFoundException);
        expect(notFoundError).toBeInstanceOf(NotFoundException);
        const unifiedPattern = /^工作流 .+ 不存在或无权访问$/;
        expect(notOwnerError.message).toMatch(unifiedPattern);
        expect(notFoundError.message).toMatch(unifiedPattern);
    });

    it('归属校验查询同时携带 taskId 与 userId（DB 复合条件，C-01 口径）', async () => {
        const { service, findCalls } = buildService([buildRow('task-1', OWNER_ID)]);
        await service.assertTaskOwnership('task-1', OWNER_ID);
        expect(findCalls).toHaveLength(1);
        expect(findCalls[0].taskId).toBe('task-1');
        expect(findCalls[0].userId).toBe(OWNER_ID);
    });
});

/** 捕获被拒绝 Promise 的异常对象（不吞掉断言失败） */
async function captureAsyncError(promise: Promise<unknown>): Promise<Error> {
    try {
        await promise;
    } catch (err) {
        return err as Error;
    }
    throw new Error('预期 Promise 拒绝但被兑现');
}