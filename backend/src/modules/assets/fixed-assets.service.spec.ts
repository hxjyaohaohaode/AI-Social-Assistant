import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { FixedAssetsService } from './fixed-assets.service';
import { FixedAssetEntity } from '../../database/entities/fixed-asset.entity';
import { MinioClientService } from './minio-client.service';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';

/**
 * C-01 数据所有权强制：固定素材写路径 owner 复合校验（Task 1.3）
 * 读路径（list/getById/getVersions）为共享素材库语义，不在本测试范围（见服务类注释）。
 */

const USER_A = 'user-a';
const USER_B = 'user-b';

function actor(id: string, permissions: string[] = ['data:own_accounts']): AuthenticatedUser {
  return {
    id,
    email: `${id}@test.local`,
    roleCodes: ['creator'],
    permissions,
    userRoles: [],
    roles: ['创作者'],
    username: id,
  };
}

function assetRow(id: string, uploadedBy: string, overrides: Partial<FixedAssetEntity> = {}): FixedAssetEntity {
  return {
    id,
    name: '素材',
    category: 'scene',
    adaptation: null,
    fileType: 'image',
    mimeType: 'image/png',
    fileSize: 1,
    storagePath: 'fixed-assets/scene/x.png',
    url: 'http://minio/x.png',
    thumbnailUrl: null,
    tags: [],
    width: null,
    height: null,
    duration: null,
    description: null,
    version: 1,
    parentId: null,
    isCurrent: true,
    isActive: true,
    sortOrder: 0,
    uploadedBy,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as unknown as FixedAssetEntity;
}

const PNG_FILE = { originalname: 'x.png', mimetype: 'image/png', size: 1024, buffer: Buffer.alloc(8) };

describe('FixedAssetsService 写路径数据所有权（C-01）', () => {
  let service: FixedAssetsService;
  let repo: { findOne: jest.Mock; find: jest.Mock; update: jest.Mock; save: jest.Mock; create: jest.Mock; remove: jest.Mock };
  let minio: { upload: jest.Mock; delete: jest.Mock };

  beforeEach(() => {
    repo = {
      findOne: jest.fn(),
      find: jest.fn(),
      update: jest.fn(),
      save: jest.fn((x) => x),
      create: jest.fn((x) => x),
      remove: jest.fn(),
    };
    minio = { upload: jest.fn().mockResolvedValue('http://minio/new.png'), delete: jest.fn().mockResolvedValue(undefined) };
    service = new FixedAssetsService(
      repo as unknown as Repository<FixedAssetEntity>,
      minio as unknown as MinioClientService,
    );
  });

  it('updateMeta owner 命中：条件复合 uploadedBy', async () => {
    repo.findOne.mockResolvedValue(assetRow('fa-1', USER_A));

    await service.updateMeta('fa-1', actor(USER_A), { name: '改名' });

    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'fa-1', uploadedBy: USER_A } });
    expect(repo.save).toHaveBeenCalled();
  });

  it('updateMeta 跨用户：404 且无写副作用', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.updateMeta('fa-1', actor(USER_B), { name: '篡改' })).rejects.toThrow(NotFoundException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('remove 跨用户：404，不删 MinIO 文件、不删库', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.remove('fa-1', actor(USER_B))).rejects.toThrow(NotFoundException);
    expect(minio.delete).not.toHaveBeenCalled();
    expect(repo.remove).not.toHaveBeenCalled();
  });

  it('remove owner 命中：删除版本树与存储对象', async () => {
    const root = assetRow('fa-1', USER_A);
    repo.findOne.mockResolvedValue(root);
    repo.find.mockResolvedValue([root, assetRow('fa-2', USER_A, { parentId: 'fa-1', version: 2 })]);

    await service.remove('fa-1', actor(USER_A));

    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'fa-1', uploadedBy: USER_A } });
    expect(minio.delete).toHaveBeenCalledTimes(2);
    expect(repo.remove).toHaveBeenCalled();
  });

  it('rollback 跨用户：404 且不改版本状态', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.rollback('fa-1', 'fa-2', actor(USER_B))).rejects.toThrow(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rollback owner 命中但目标版本不属于该素材版本树：404', async () => {
    repo.findOne.mockResolvedValue(assetRow('fa-1', USER_A));
    // 目标版本挂在别的素材（parentId 指向 fa-9）
    repo.findOne.mockResolvedValueOnce(assetRow('fa-1', USER_A)).mockResolvedValueOnce(
      assetRow('fa-other', USER_A, { parentId: 'fa-9', version: 2 }),
    );

    await expect(service.rollback('fa-1', 'fa-other', actor(USER_A))).rejects.toThrow(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('replace 跨用户：404 且不上传新文件', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.replace('fa-1', PNG_FILE, actor(USER_B))).rejects.toThrow(NotFoundException);
    expect(minio.upload).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('管理员（data:all_accounts）：条件仅 { id }，可管理任意素材', async () => {
    repo.findOne.mockResolvedValue(assetRow('fa-1', USER_A));

    await service.updateMeta('fa-1', actor('admin-1', ['*']), { isActive: false });

    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'fa-1' } });
  });
});