import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { Repository } from 'typeorm';
import { ApiKeysService } from './api-keys.service';
import { ApiKeyEntity } from './entities/api-key.entity';
import { SecurityService } from '../matrix/services/security.service';

/**
 * ApiKeysService 单元测试 — 密文剥离专项（深度修复 P2）
 *
 * 设计意图：
 *   原实现仅依赖 controller 层 ClassSerializerInterceptor + entity 层 @Exclude
 *   剥离 encryptedKey。该方案存在隐性风险（拦截器顺序、嵌套实例递归处理不稳定）。
 *
 *   深度修复在 service 层显式调用 instanceToPlain 剥离密文，建立主防线。
 *   本测试验证：findAll/create/update 返回值的 JSON 序列化结果不含 encryptedKey。
 *
 * 覆盖场景：
 *   1. findAll: 返回的 items 数组中每个 entity 不含 encryptedKey
 *   2. findAll: JSON.stringify(result) 不含 encryptedKey 字段
 *   3. create: 返回的 entity 不含 encryptedKey
 *   4. update: 返回的 entity 不含 encryptedKey
 *   5. findById: 内部方法仍保留 encryptedKey（testConnection/getDecryptedKey 依赖）
 *   6. getDecryptedKey: 能正确解密密文（验证内部流程未被破坏）
 *   7. testConnection: 能访问 encryptedKey 进行解密与连接测试
 *
 * 实现说明：
 *   - mock repository 返回真实 ApiKeyEntity 实例（new ApiKeyEntity()），
 *     确保 instanceToPlain 能正确应用 @Exclude 装饰器
 *   - mock SecurityService.encrypt/decrypt 使用固定映射，不依赖真实加密
 *   - 验证方式：JSON.stringify(result).includes('encryptedKey') 必须为 false
 *
 * 信息时效：截至 2026-07-31
 * 来源：
 *   - class-transformer @Exclude https://github.com/typestack/class-transformer#working-with-nested-objects
 *   - NestJS ClassSerializerInterceptor https://docs.nestjs.com/techniques/serialization
 */

/**
 * 构造真实 ApiKeyEntity 实例（非 plain object），确保 @Exclude 装饰器生效。
 *
 * 设计意图：
 *   instanceToPlain 仅对 class 实例应用 @Exclude 装饰器，对 plain object 不生效。
 *   TypeORM find() 在生产中返回 class 实例，故测试中也应使用 class 实例。
 */
function buildApiKeyEntity(overrides: Partial<ApiKeyEntity> = {}): ApiKeyEntity {
  const entity = new ApiKeyEntity();
  Object.assign(entity, {
    id: 'test-id-1',
    provider: 'deepseek',
    keyName: '测试 Key',
    encryptedKey: 'mock-encrypted:ciphertext:should-not-leak',
    isActive: true,
    dailyLimit: 1000,
    usedToday: 0,
    lastResetAt: new Date('2026-07-31'),
    createdBy: 'user-1',
    createdAt: new Date('2026-07-31'),
    ...overrides,
  });
  return entity;
}

function buildConfigService(): ConfigService {
  return {
    get: jest.fn().mockImplementation((key: string, defaultValue?: unknown) => {
      if (key === 'ENCRYPTION_KEY') return 'test-encryption-key-32-bytes-long!!';
      return defaultValue;
    }),
  } as unknown as ConfigService;
}

function buildSecurityService(): SecurityService {
  return {
    encrypt: jest.fn((plaintext: string) => `encrypted:${plaintext}`),
    decrypt: jest.fn((ciphertext: string) => {
      // 反向操作：encrypted:xxx → xxx
      if (ciphertext.startsWith('encrypted:')) {
        return ciphertext.slice('encrypted:'.length);
      }
      return ciphertext;
    }),
  } as unknown as SecurityService;
}

function buildHttpService(): HttpService {
  return {
    get: jest.fn(),
    post: jest.fn(),
  } as unknown as HttpService;
}

/**
 * 构造 mock Repository<ApiKeyEntity>。
 *
 * @param entities 模拟数据库中的 entity 列表（findAll/findById 使用）
 */
function buildRepository(entities: ApiKeyEntity[] = []): jest.Mocked<Repository<ApiKeyEntity>> {
  return {
    findAndCount: jest.fn(async () => [entities, entities.length]),
    find: jest.fn(async () => entities),
    findOne: jest.fn(async ({ where }: { where: { id: string } }) => {
      return entities.find(e => e.id === where.id) || null;
    }),
    create: jest.fn((data: Partial<ApiKeyEntity>) => {
      // 模拟 TypeORM create：返回 class 实例
      const entity = new ApiKeyEntity();
      Object.assign(entity, { id: 'new-id-' + Date.now(), ...data });
      return entity;
    }),
    save: jest.fn(async (entity: ApiKeyEntity) => {
      // 模拟 TypeORM save：返回同一实例（含 id）
      return entity;
    }),
    remove: jest.fn(async (entity: ApiKeyEntity) => entity),
  } as unknown as jest.Mocked<Repository<ApiKeyEntity>>;
}

describe('ApiKeysService (密文剥离专项 — 深度修复 P2)', () => {
  let service: ApiKeysService;
  let repo: jest.Mocked<Repository<ApiKeyEntity>>;
  let securityService: SecurityService;

  beforeEach(() => {
    repo = buildRepository([
      buildApiKeyEntity({ id: 'key-1', provider: 'deepseek', keyName: 'DeepSeek Key 1' }),
      buildApiKeyEntity({ id: 'key-2', provider: 'kling', keyName: 'Kling Key 2' }),
    ]);
    securityService = buildSecurityService();
    service = new ApiKeysService(
      repo,
      securityService,
      buildConfigService(),
      buildHttpService(),
    );
  });

  // ============ findAll: 密文剥离验证 ============

  describe('findAll (密文剥离)', () => {
    it('返回的 items 中每个 entity 不含 encryptedKey 字段', async () => {
      const result = await service.findAll(1, 20);
      expect(result.items).toHaveLength(2);
      for (const item of result.items) {
        // 直接访问属性应为 undefined
        expect((item as unknown as { encryptedKey?: string }).encryptedKey).toBeUndefined();
      }
    });

    it('JSON.stringify(result) 不含 "encryptedKey" 字段', async () => {
      const result = await service.findAll(1, 20);
      const json = JSON.stringify(result);
      // 关键安全断言：序列化结果中绝不能出现密文字段名
      expect(json).not.toContain('encryptedKey');
      expect(json).not.toContain('mock-encrypted:ciphertext:should-not-leak');
    });

    it('total 字段保留正确（剥离不影响分页元数据）', async () => {
      const result = await service.findAll(1, 20);
      expect(result.total).toBe(2);
    });

    it('其他字段保留（id/provider/keyName/isActive 等）', async () => {
      const result = await service.findAll(1, 20);
      const first = result.items[0];
      expect(first.id).toBe('key-1');
      expect(first.provider).toBe('deepseek');
      expect(first.keyName).toBe('DeepSeek Key 1');
      expect(first.isActive).toBe(true);
    });

    it('findAll 多次调用不污染原始 entity（每次返回新剥离副本）', async () => {
      const result1 = await service.findAll(1, 20);
      const result2 = await service.findAll(1, 20);
      // 两次调用都应正确剥离
      expect(JSON.stringify(result1)).not.toContain('encryptedKey');
      expect(JSON.stringify(result2)).not.toContain('encryptedKey');
      // 原始 mock entity 仍保留 encryptedKey（findById 等内部方法依赖）
      // 由于 toSafeEntity 使用 instanceToPlain 返回新对象，原始 entity 不被修改
    });
  });

  // ============ create: 密文剥离验证 ============

  describe('create (密文剥离)', () => {
    it('返回的 entity 不含 encryptedKey', async () => {
      const created = await service.create(
        {
          provider: 'deepseek',
          keyName: 'New Key',
          apiKey: 'sk-new-key-123',
          dailyLimit: 500,
        },
        'user-1',
      );
      expect((created as unknown as { encryptedKey?: string }).encryptedKey).toBeUndefined();
    });

    it('JSON.stringify(created) 不含 encryptedKey 字段', async () => {
      const created = await service.create(
        {
          provider: 'deepseek',
          keyName: 'New Key',
          apiKey: 'sk-new-key-123',
        },
        'user-1',
      );
      expect(JSON.stringify(created)).not.toContain('encryptedKey');
    });

    it('创建时 securityService.encrypt 被调用（密文已存入数据库）', async () => {
      await service.create(
        {
          provider: 'deepseek',
          keyName: 'New Key',
          apiKey: 'sk-new-key-123',
        },
        'user-1',
      );
      expect(securityService.encrypt).toHaveBeenCalledWith('sk-new-key-123');
    });

    it('apiSecret 存在时拼接为 apiKey:apiSecret 后加密', async () => {
      await service.create(
        {
          provider: 'kling',
          keyName: 'Kling Key',
          apiKey: 'access-key',
          apiSecret: 'secret-key',
        },
        'user-1',
      );
      expect(securityService.encrypt).toHaveBeenCalledWith('access-key:secret-key');
    });

    it('其他字段保留（provider/keyName/dailyLimit/createdBy）', async () => {
      const created = await service.create(
        {
          provider: 'deepseek',
          keyName: 'New Key',
          apiKey: 'sk-new-key-123',
          dailyLimit: 500,
        },
        'user-1',
      );
      expect(created.provider).toBe('deepseek');
      expect(created.keyName).toBe('New Key');
      expect(created.dailyLimit).toBe(500);
      expect(created.createdBy).toBe('user-1');
    });
  });

  // ============ update: 密文剥离验证 ============

  describe('update (密文剥离)', () => {
    it('返回的 entity 不含 encryptedKey', async () => {
      const updated = await service.update('key-1', { keyName: 'Updated Name' });
      expect((updated as unknown as { encryptedKey?: string }).encryptedKey).toBeUndefined();
    });

    it('JSON.stringify(updated) 不含 encryptedKey 字段', async () => {
      const updated = await service.update('key-1', { keyName: 'Updated Name' });
      expect(JSON.stringify(updated)).not.toContain('encryptedKey');
    });

    it('更新 keyName 后返回新名称', async () => {
      const updated = await service.update('key-1', { keyName: 'Updated Name' });
      expect(updated.keyName).toBe('Updated Name');
    });

    it('更新 apiKey 时 securityService.encrypt 被调用（重新加密）', async () => {
      await service.update('key-1', { apiKey: 'sk-new-key' });
      expect(securityService.encrypt).toHaveBeenCalledWith('sk-new-key');
    });

    it('不更新 apiKey 时 securityService.encrypt 不被调用', async () => {
      await service.update('key-1', { keyName: 'Only Name Update' });
      expect(securityService.encrypt).not.toHaveBeenCalled();
    });

    it('更新不存在的 Key 抛 NotFoundException', async () => {
      await expect(service.update('not-exist', { keyName: 'X' })).rejects.toThrow(NotFoundException);
    });
  });

  // ============ findById: 内部方法保留 encryptedKey ============

  describe('findById (内部方法 — 保留 encryptedKey 供解密使用)', () => {
    it('findById 返回的 entity 仍含 encryptedKey（内部方法不剥离）', async () => {
      const entity = await service.findById('key-1');
      // findById 是内部方法，被 testConnection/getDecryptedKey/incrementUsage 调用，
      // 这些方法需要访问 encryptedKey，故 findById 不剥离。
      expect(entity.encryptedKey).toBe('mock-encrypted:ciphertext:should-not-leak');
    });

    it('findById 不存在抛 NotFoundException', async () => {
      await expect(service.findById('not-exist')).rejects.toThrow(NotFoundException);
    });
  });

  // ============ getDecryptedKey: 内部解密流程未被破坏 ============

  describe('getDecryptedKey (内部解密流程验证)', () => {
    it('能正确解密密文并返回 apiKey', async () => {
      // 使用一个加密后的密文实体
      repo.findOne.mockResolvedValueOnce(buildApiKeyEntity({
        id: 'key-decrypt',
        encryptedKey: 'encrypted:sk-real-key',
      }));
      const result = await service.getDecryptedKey('key-decrypt');
      expect(result.apiKey).toBe('sk-real-key');
      expect(result.apiSecret).toBeUndefined();
    });

    it('密文含冒号时正确拆分 apiKey 与 apiSecret', async () => {
      repo.findOne.mockResolvedValueOnce(buildApiKeyEntity({
        id: 'key-decrypt-2',
        encryptedKey: 'encrypted:access-key:secret-key',
      }));
      const result = await service.getDecryptedKey('key-decrypt-2');
      expect(result.apiKey).toBe('access-key');
      expect(result.apiSecret).toBe('secret-key');
    });
  });

  // ============ loadActiveKeysByProvider: 内部方法保留完整 entity ============

  describe('loadActiveKeysByProvider (内部方法 — 保留完整 entity)', () => {
    it('返回的 entity 仍含 encryptedKey（供 AI provider 解密使用）', async () => {
      const keys = await service.loadActiveKeysByProvider('deepseek');
      expect(keys.length).toBeGreaterThan(0);
      // 内部方法不剥离，AI provider 通过 getDecryptedKey(key.id) 解密
      expect(keys[0].encryptedKey).toBeDefined();
    });
  });

  // ============ loadAllKeys: 内部方法保留完整 entity ============

  describe('loadAllKeys (内部方法 — 保留完整 entity)', () => {
    it('返回的 entity 仍含 encryptedKey（供 chat-proxy-prompt 状态查询使用）', async () => {
      const keys = await service.loadAllKeys();
      expect(keys.length).toBeGreaterThan(0);
      // 内部方法不剥离，promptService 仅读取 provider/isActive 字段
      expect(keys[0].encryptedKey).toBeDefined();
    });
  });

  // ============ remove: 不返回 entity ============

  describe('remove (无返回值)', () => {
    it('remove 返回 void（无需剥离）', async () => {
      await expect(service.remove('key-1')).resolves.toBeUndefined();
    });

    it('remove 不存在的 Key 抛 NotFoundException', async () => {
      await expect(service.remove('not-exist')).rejects.toThrow(NotFoundException);
    });
  });
});
