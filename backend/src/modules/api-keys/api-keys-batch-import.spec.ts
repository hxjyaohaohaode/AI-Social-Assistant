import { BadRequestException } from '@nestjs/common';
import { ApiKeysService } from './api-keys.service';
import { ApiKeyEntity } from './entities/api-key.entity';

/**
 * Task 2.2 / H-05：API Key 批量导入测试
 *
 * 断言核心：
 * 1. 解析格式：纯 key / key:secret / key,label / # 注释与空行跳过
 * 2. 逐条复用 create（加密 + createdBy 归属）；单条失败不中断整体
 * 3. keyName 自动生成或取备注
 */
describe('ApiKeysService.batchImport（Task 2.2）', () => {
  let service: ApiKeysService;
  let apiKeyRepo: { create: jest.Mock; save: jest.Mock; findAndCount: jest.Mock };
  let securityService: { encrypt: jest.Mock };

  beforeEach(() => {
    apiKeyRepo = { create: jest.fn((x) => x), save: jest.fn((x) => x), findAndCount: jest.fn() };
    securityService = { encrypt: jest.fn((k) => `enc(${k})`) };
    service = new ApiKeysService(
      apiKeyRepo as never,
      securityService as never,
      {} as never,
      {} as never,
    );
  });

  it('混合格式：纯 key / key:secret / key,label / 注释与空行', async () => {
    const content = [
      '# 以下是导入清单',
      '',
      'sk-plain',
      'ak123:sk456',
      'sk-labeled,主力账号',
    ].join('\n');
    const result = await service.batchImport('deepseek', content, 'user-1');
    expect(result.imported).toBe(3);
    expect(result.failed).toBe(0);

    const savedArgs = apiKeyRepo.save.mock.calls.map((c) => c[0]);
    expect(savedArgs[0]).toMatchObject({
      provider: 'deepseek',
      keyName: 'deepseek-import-1',
      encryptedKey: 'enc(sk-plain)',
      createdBy: 'user-1',
    });
    expect(savedArgs[1]).toMatchObject({
      keyName: 'deepseek-import-2',
      encryptedKey: 'enc(ak123:sk456)',
    });
    expect(savedArgs[2]).toMatchObject({ keyName: '主力账号' });
  });

  it('单条失败（save 抛错）计入行号明细，其余继续', async () => {
    apiKeyRepo.save
      .mockRejectedValueOnce(new Error('duplicate'))
      .mockResolvedValueOnce({ id: 'k2' } as ApiKeyEntity);
    const result = await service.batchImport('kling', 'sk-1\nsk-2', 'user-1');
    expect(result.imported).toBe(1);
    expect(result.details).toEqual([{ line: 1, reason: 'duplicate' }]);
  });

  it('key 为空（分隔符开头）计失败，不调用 create', async () => {
    const result = await service.batchImport('deepseek', ',label-only', 'user-1');
    expect(result.imported).toBe(0);
    expect(result.details).toEqual([{ line: 1, reason: 'Key 为空' }]);
  });
});