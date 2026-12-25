import { randomUUID } from 'crypto';
import type { Repository } from 'typeorm';

/**
 * 执行态持久化单测共享 mock — Task 3.5
 *
 * 设计意图：
 *   1. InMemoryExecutionRepo：以数组模拟 PostgreSQL 行为的轻量 Repository 桩——
 *      关键是 update(criteria, set) 严格按 where 条件匹配并返回 affected，
 *      使"归属校验下沉 DB 复合条件"与"并发双确认仅一次生效"的语义在单测中
 *      与真实数据库一致（条件不命中即 affected=0）
 *   2. 支持 TypeORM FindOperator（MoreThan / LessThan / In）与
 *      UpdateValueSource 函数值（version: () => 'version + 1'）
 *   3. InMemoryRedis：记录 get/set/del/sadd 调用供恢复扫描与缓存一致性断言
 *   4. 零 jest 依赖（纯 TS），可被多个 spec 共享；类型以鸭子断言转 Repository
 *
 * 信息时效：截至 2026-08-14
 */

/** TypeORM FindOperator 的可识别形态（单测判定用，避免直接依赖内部类） */
interface OperatorLike {
    _type: string;
    value: unknown;
}

/** 判定 where 值是否为 FindOperator */
function isOperator(value: unknown): value is OperatorLike {
    return (
        typeof value === 'object' &&
        value !== null &&
        '_type' in value &&
        'value' in value
    );
}

/** 单行是否匹配 where 条件（等值 / MoreThan / LessThan / In） */
function matchesWhere(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
    for (const [key, condition] of Object.entries(where)) {
        const actual = row[key];
        if (isOperator(condition)) {
            const expected = condition.value;
            switch (condition._type) {
                case 'moreThan':
                    if (!(new Date(actual as string).getTime() > new Date(expected as string).getTime())) return false;
                    break;
                case 'lessThan':
                    if (!(new Date(actual as string).getTime() < new Date(expected as string).getTime())) return false;
                    break;
                case 'in':
                    if (!Array.isArray(expected) || !expected.includes(actual)) return false;
                    break;
                default:
                    if (actual !== expected) return false;
            }
            continue;
        }
        // 等值匹配（Date 与字符串分别归一比较）
        const a = actual instanceof Date ? actual.getTime() : actual;
        const b = condition instanceof Date ? (condition as Date).getTime() : condition;
        if (a !== b) return false;
    }
    return true;
}

/** 应用 update 的 set 子句（函数值仅支持 version 自增表达式） */
function applySet(row: Record<string, unknown>, set: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(set)) {
        if (typeof value === 'function') {
            // () => 'version + 1'
            row[key] = (row[key] as number) + 1;
        } else {
            row[key] = value;
        }
    }
}

/** update/delete 调用记录（断言 WHERE 含 owner 复合条件用） */
export interface WriteCall {
    where: Record<string, unknown>;
    set?: Record<string, unknown>;
}

/** 以数组模拟 DB 行为的 Repository 桩 */
export class InMemoryExecutionRepo<T extends { executionId: string; version?: number }> {
    readonly rows: T[] = [];
    readonly updateCalls: WriteCall[] = [];
    readonly deleteCalls: Array<Record<string, unknown>> = [];

    create(entity: T): T {
        return entity;
    }

    async save(entity: T): Promise<T> {
        const existing = this.rows.find((r) => r.executionId === entity.executionId);
        if (existing) {
            Object.assign(existing, entity);
        } else {
            this.rows.push({ ...(entity as object), id: randomUUID() } as unknown as T);
        }
        return entity;
    }

    async findOne(options: { where: Record<string, unknown> }): Promise<T | null> {
        const row = this.rows.find((r) => matchesWhere(r as unknown as Record<string, unknown>, options.where));
        return row ? { ...row } : null;
    }

    async find(options: { where: Record<string, unknown> }): Promise<T[]> {
        return this.rows
            .filter((r) => matchesWhere(r as unknown as Record<string, unknown>, options.where))
            .map((r) => ({ ...r }));
    }

    async update(where: Record<string, unknown>, set: Record<string, unknown>): Promise<{ affected: number }> {
        this.updateCalls.push({ where, set });
        let affected = 0;
        for (const row of this.rows) {
            if (matchesWhere(row as unknown as Record<string, unknown>, where)) {
                applySet(row as unknown as Record<string, unknown>, set);
                affected += 1;
            }
        }
        return { affected };
    }

    async delete(where: Record<string, unknown>): Promise<{ affected: number }> {
        this.deleteCalls.push(where);
        let affected = 0;
        for (let i = this.rows.length - 1; i >= 0; i--) {
            if (matchesWhere(this.rows[i] as unknown as Record<string, unknown>, where)) {
                this.rows.splice(i, 1);
                affected += 1;
            }
        }
        return { affected };
    }

    async count(options: { where: Record<string, unknown> }): Promise<number> {
        return this.rows.filter((r) => matchesWhere(r as unknown as Record<string, unknown>, options.where)).length;
    }

    /** 鸭子断言转 Repository（供构造函数注入） */
    asRepository(): Repository<T> {
        return this as unknown as Repository<T>;
    }
}

/** Redis 调用记录 */
export interface RedisCall {
    op: 'get' | 'set' | 'del' | 'sadd';
    key: string;
    ttlSeconds?: number;
}

/** 记录调用并模拟键值行为的 Redis 桩 */
export class InMemoryRedis {
    readonly kv = new Map<string, string>();
    readonly sets = new Map<string, Set<string>>();
    readonly calls: RedisCall[] = [];

    async get(key: string): Promise<string | null> {
        this.calls.push({ op: 'get', key });
        return this.kv.get(key) ?? null;
    }

    async set(key: string, value: string, mode?: string, ttlSeconds?: number): Promise<'OK'> {
        this.calls.push({ op: 'set', key, ttlSeconds });
        this.kv.set(key, value);
        return 'OK';
    }

    async del(key: string): Promise<number> {
        this.calls.push({ op: 'del', key });
        return this.kv.delete(key) ? 1 : 0;
    }

    async sadd(key: string, member: string): Promise<number> {
        this.calls.push({ op: 'sadd', key });
        if (!this.sets.has(key)) this.sets.set(key, new Set());
        this.sets.get(key)!.add(member);
        return 1;
    }
}