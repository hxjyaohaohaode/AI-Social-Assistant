import { ServiceUnavailableException } from '@nestjs/common';
import { RefreshTokenBlacklistService } from './refresh-token-blacklist.service';

/**
 * RefreshTokenBlacklistService 单元测试（P1-07.3 / P1-07.4）
 *
 * 覆盖场景（任务 P1-07 验证要求）：
 *   1. revoke: 调用 Redis SET key value EX ttl，TTL = 剩余有效期（秒）
 *   2. revoke: 已过期 token 跳过（不调用 Redis）
 *   3. revoke: 空 jti 跳过
 *   4. revoke: Redis 不可达 → 抛 ServiceUnavailableException(503)
 *   5. isRevoked: 调用 Redis EXISTS，返回 1 → true，0 → false
 *   6. isRevoked: 空 jti 返回 false（不调用 Redis）
 *   7. isRevoked: Redis 不可达 → 抛 ServiceUnavailableException(503)
 *
 * Mock 策略：
 *   - Redis：mock set/exists 两个方法，通过 jest.Mock 控制返回值与抛错
 *   - 不依赖 NestJS DI，直接 new RefreshTokenBlacklistService(redis)
 *
 * 信息时效：截至 2026-07-30
 * 依据：
 *   - ioredis 5.x API https://github.com/redis/ioredis
 *   - RFC 7519 §4.1.7（jti 声明）
 *   - spec harden-all-audit-findings P1-07
 */

describe('RefreshTokenBlacklistService (P1-07 Redis 黑名单)', () => {
  let service: RefreshTokenBlacklistService;
  let mockRedis: {
    set: jest.Mock;
    exists: jest.Mock;
  };

  beforeEach(() => {
    mockRedis = {
      set: jest.fn().mockResolvedValue('OK'),
      exists: jest.fn().mockResolvedValue(0),
    };
    service = new RefreshTokenBlacklistService(mockRedis as unknown as never);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ============ revoke 测试 ============

  it('revoke: 调用 Redis SET key value EX ttl，TTL = 剩余有效期（秒）', async () => {
    const jti = 'test-jti-uuid';
    const expiresAtMs = Date.now() + 3600 * 1000; // 1 小时后过期

    await service.revoke(jti, expiresAtMs);

    // 应调用 SET，参数为 key、value、EX、ttl
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    const args = mockRedis.set.mock.calls[0];
    expect(args[0]).toBe('auth:refresh:blacklist:test-jti-uuid');
    expect(args[1]).toBe('1');
    expect(args[2]).toBe('EX');
    // TTL 应在 3595-3605 秒之间（允许 5 秒测试波动）
    expect(args[3]).toBeGreaterThanOrEqual(3595);
    expect(args[3]).toBeLessThanOrEqual(3605);
  });

  it('revoke: TTL 下限为 1 秒（expiresAt 与 now 极接近时不产生 TTL=0）', async () => {
    const jti = 'test-jti-min-ttl';
    const expiresAtMs = Date.now() + 500; // 0.5 秒后过期

    await service.revoke(jti, expiresAtMs);

    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    const ttl = mockRedis.set.mock.calls[0][3];
    expect(ttl).toBeGreaterThanOrEqual(1);
  });

  it('revoke: 已过期 token 跳过（不调用 Redis）', async () => {
    const jti = 'expired-jti';
    const expiresAtMs = Date.now() - 1000; // 1 秒前已过期

    await service.revoke(jti, expiresAtMs);

    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('revoke: 空 jti 跳过（不调用 Redis）', async () => {
    await service.revoke('', Date.now() + 3600 * 1000);
    await service.revoke('   ', Date.now() + 3600 * 1000);

    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('revoke: Redis SET 抛错 → 抛 ServiceUnavailableException(503)', async () => {
    mockRedis.set.mockRejectedValue(new Error('Redis connection lost'));

    await expect(
      service.revoke('some-jti', Date.now() + 3600 * 1000),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('revoke: ServiceUnavailableException 消息为 "refresh blacklist unavailable"', async () => {
    mockRedis.set.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(service.revoke('some-jti', Date.now() + 3600 * 1000)).rejects.toThrow(
      'refresh blacklist unavailable',
    );
  });

  // ============ isRevoked 测试 ============

  it('isRevoked: 调用 Redis EXISTS，返回 1 → true（已撤销）', async () => {
    mockRedis.exists.mockResolvedValue(1);
    const result = await service.isRevoked('revoked-jti');
    expect(mockRedis.exists).toHaveBeenCalledWith('auth:refresh:blacklist:revoked-jti');
    expect(result).toBe(true);
  });

  it('isRevoked: Redis EXISTS 返回 0 → false（未撤销）', async () => {
    mockRedis.exists.mockResolvedValue(0);
    const result = await service.isRevoked('active-jti');
    expect(mockRedis.exists).toHaveBeenCalledWith('auth:refresh:blacklist:active-jti');
    expect(result).toBe(false);
  });

  it('isRevoked: 空 jti 返回 false（不调用 Redis）', async () => {
    expect(await service.isRevoked('')).toBe(false);
    expect(await service.isRevoked('   ')).toBe(false);
    expect(mockRedis.exists).not.toHaveBeenCalled();
  });

  it('isRevoked: Redis EXISTS 抛错 → 抛 ServiceUnavailableException(503)', async () => {
    mockRedis.exists.mockRejectedValue(new Error('Redis timeout'));

    await expect(service.isRevoked('some-jti')).rejects.toThrow(ServiceUnavailableException);
  });

  it('isRevoked: ServiceUnavailableException 消息为 "refresh blacklist unavailable"', async () => {
    mockRedis.exists.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(service.isRevoked('some-jti')).rejects.toThrow(
      'refresh blacklist unavailable',
    );
  });

  // ============ 集成场景：revoke 后 isRevoked 返回 true ============

  it('集成场景: revoke 后 isRevoked 返回 true（模拟 Redis 行为）', async () => {
    // 模拟 Redis 内存：revoke 写入后 exists 返回 1
    const store = new Set<string>();
    mockRedis.set.mockImplementation(async (key: string, _value: string) => {
      store.add(key);
      return 'OK';
    });
    mockRedis.exists.mockImplementation(async (key: string) => (store.has(key) ? 1 : 0));

    const jti = 'integration-jti';
    expect(await service.isRevoked(jti)).toBe(false);

    await service.revoke(jti, Date.now() + 3600 * 1000);

    expect(await service.isRevoked(jti)).toBe(true);
  });
});
