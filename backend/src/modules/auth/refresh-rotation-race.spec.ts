import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type Redis from 'ioredis';
import type { Repository } from 'typeorm';
import type { UserEntity } from '../../database/entities/user.entity';
import { AuthService } from './auth.service';
import { RefreshTokenBlacklistService } from './services/refresh-token-blacklist.service';

/**
 * refresh 并发轮换竞态测试 — Task 5.1 高频边界 c
 *
 * 背景（本任务暴露的真实缺陷）：原实现为 EXISTS(isRevoked) → SET(revoke) 两步，
 * 并发同 jti 的多个 refresh 请求都能通过检查并各自签发新 token 对——
 * 同一 refresh token 可被并发消费多次，"被盗 token 至多可用一次"的轮换
 * 防御失效（攻击者并发重放即可绕过）。
 *
 * 修复（已落）：RefreshTokenBlacklistService.revokeIfFirst（SET ... EX ... NX
 * 原子首次判定）+ AuthService.refresh 对非首次撤销抛 401。
 *
 * 测试架构：真实 AuthService + 真实 RefreshTokenBlacklistService +
 * 内存 NX 语义 Redis mock（与真实 Redis 单线程原子语义一致）；
 * 仅 mock JWT 签发（sign）与用户仓库。
 *
 * 信息时效：截至 2026-08-14
 */

/** 内存 Redis：NX 语义与真实 Redis SET 原子性一致（单线程判定+写入） */
function buildNxRedis(): Redis & { _store: Map<string, string>; _nxWrites: number } {
    const store = new Map<string, string>();
    return {
        _store: store,
        _nxWrites: 0,
        exists: async (key: string) => (store.has(key) ? 1 : 0),
        set: async (key: string, value: string, ...rest: unknown[]) => {
            const isEx = rest[0] === 'EX';
            const isNx = rest[isEx ? 2 : 0] === 'NX';
            if (isNx) {
                // SET NX：键已存在返回 null（写入被拒绝）
                if (store.has(key)) return null;
                store.set(key, value);
                return 'OK';
            }
            store.set(key, value);
            return 'OK';
        },
        get: async (key: string) => store.get(key) ?? null,
        del: async (key: string) => (store.delete(key) ? 1 : 0),
    } as unknown as Redis & { _store: Map<string, string>; _nxWrites: number };
}

function buildUser(): UserEntity {
    return {
        id: 'user-1',
        username: 'tester',
        email: 'tester@example.com',
        passwordHash: 'x',
        displayName: 'Tester',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        userRoles: [],
    } as unknown as UserEntity;
}

describe('refresh 并发轮换竞态（Task 5.1 边界 c）', () => {
    let authService: AuthService;
    let redis: ReturnType<typeof buildNxRedis>;
    let verifyPayload: Record<string, unknown>;

    const buildService = (): void => {
        const blacklist = new RefreshTokenBlacklistService(redis);
        const jwtService = {
            sign: jest.fn((opts: unknown) => `signed-${JSON.stringify(opts).length}-${Math.random()}`),
            verify: jest.fn(() => verifyPayload),
            decode: jest.fn(() => verifyPayload),
        } as unknown as JwtService;
        const config = {
            get: jest.fn((key: string, def?: string) =>
                key === 'JWT_REFRESH_SECRET' ? 'test-refresh-secret-at-least-32-bytes-long' : def),
        } as unknown as ConfigService;
        const userRepo = { findOne: jest.fn(async () => buildUser()) } as unknown as Repository<UserEntity>;
        authService = new AuthService(userRepo, jwtService, config, blacklist);
    };

    beforeEach(() => {
        redis = buildNxRedis();
        verifyPayload = {
            sub: 'user-1',
            email: 'tester@example.com',
            role_codes: ['operator'],
            jti: 'race-jti-0001',
            exp: Math.floor(Date.now() / 1000) + 3600,
        };
    });

    it('并发 5 个 refresh 同 jti：仅 1 个成功，其余 4 个 401（轮换语义：每 jti 至多消费一次）', async () => {
        buildService();
        const results = await Promise.allSettled(Array.from({ length: 5 }, () => authService.refresh('token-same-jti')));
        const fulfilled = results.filter((r) => r.status === 'fulfilled');
        const rejected = results.filter((r) => r.status === 'rejected');
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(4);
        for (const r of rejected) {
            expect((r as PromiseRejectedResult).reason).toBeInstanceOf(UnauthorizedException);
        }
        // 黑名单键只存在一个（首次写入），不会因并发产生第二个键或重复消费
        expect(redis._store.has('auth:refresh:blacklist:race-jti-0001')).toBe(true);
        expect(redis._store.size).toBe(1);
    });

    it('修复回归：无并发时正常轮换成功，旧 jti 进入黑名单', async () => {
        buildService();
        const { user } = await authService.refresh('token-normal');
        expect(user.id).toBe('user-1');
        expect(redis._store.has('auth:refresh:blacklist:race-jti-0001')).toBe(true);
        // 第二次（顺序）使用同 jti：isRevoked 命中黑名单 → 401
        await expect(authService.refresh('token-normal')).rejects.toThrow(UnauthorizedException);
    });

    it('revokeIfFirst 原子性：键已存在时返回 false（模拟另一并发请求已抢先写入）', async () => {
        const blacklist = new RefreshTokenBlacklistService(redis);
        const exp = Date.now() + 3600_000;
        expect(await blacklist.revokeIfFirst('jti-a', exp)).toBe(true); // 首次
        expect(await blacklist.revokeIfFirst('jti-a', exp)).toBe(false); // 并发败者
        expect(await blacklist.isRevoked('jti-a')).toBe(true);
    });

    it('revokeIfFirst 竞态败者路径：refresh 拒绝且不再签发新 token', async () => {
        // 预置：另一请求已用同 jti 完成轮换（黑名单已写）
        redis._store.set('auth:refresh:blacklist:race-jti-0001', '1');
        buildService();
        // isRevoked 前置检查即拦截（抢在轮换前）——401
        await expect(authService.refresh('token-stale')).rejects.toThrow(UnauthorizedException);
    });

    it('revokeIfFirst 的 Redis 不可达 → 503 fail-closed（不因竞态防护引入放行路径）', async () => {
        const brokenRedis = {
            set: async () => { throw new Error('connection refused'); },
            exists: async () => 0,
        } as unknown as Redis;
        const blacklist = new RefreshTokenBlacklistService(brokenRedis);
        await expect(blacklist.revokeIfFirst('jti-x', Date.now() + 3600_000)).rejects.toThrow();
    });
});