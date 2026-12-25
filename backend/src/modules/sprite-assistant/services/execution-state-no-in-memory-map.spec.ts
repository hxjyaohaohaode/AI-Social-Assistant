import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * 执行态内存 Map 清除 grep 断言 — Task 3.5 验收项（spec："内存 Map 全部移除"）
 *
 * 设计意图：
 *   Task 3.5 将 pending/workflow 执行态从单进程内存 Map 迁移到 PostgreSQL 持久化
 *   （M-08 彻底修复）。本 spec 以源码级断言防止回归：
 *     1. PendingExecutionService 不得再出现 pendingMap
 *     2. WorkflowOrchestratorService 不得再出现 executions = new Map
 *     3. 两个服务均不得持有任何实例级 Map 存储（字符串匹配 "new Map<"）
 *
 * 信息时效：截至 2026-08-14
 */

const servicesDir = join(__dirname);

describe('执行态服务源码无内存 Map 残留（M-08）', () => {
    it('pending-execution.service.ts 无 pendingMap', () => {
        const source = readFileSync(join(servicesDir, 'pending-execution.service.ts'), 'utf-8');
        expect(source).not.toContain('pendingMap');
    });

    it('workflow-orchestrator.service.ts 无 executions = new Map', () => {
        const source = readFileSync(join(servicesDir, 'workflow-orchestrator.service.ts'), 'utf-8');
        expect(source).not.toContain('executions = new Map');
    });

    it('两个执行态服务均无实例级 Map 存储声明', () => {
        for (const file of ['pending-execution.service.ts', 'workflow-orchestrator.service.ts']) {
            const source = readFileSync(join(servicesDir, file), 'utf-8');
            expect(source).not.toContain('new Map<');
            expect(source).not.toMatch(/private\s+readonly\s+\w+\s*=\s*new Map/);
        }
    });
});