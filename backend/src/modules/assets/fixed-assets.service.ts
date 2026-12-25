import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, type FindOptionsWhere } from 'typeorm';
import { FixedAssetEntity } from '../../database/entities/fixed-asset.entity';
import { MinioClientService } from './minio-client.service';
import { v4 as uuidv4 } from 'uuid';
import { resolveScope, isAllScope, type ActorScope, type ScopedActor } from '../../common/utils/actor-scope.util';

const ALLOWED_CATEGORIES = new Set(['character', 'scene', 'prop', 'background', 'music']);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
]);

const IMAGE_MAX_SIZE = 20 * 1024 * 1024;
const VIDEO_MAX_SIZE = 500 * 1024 * 1024;
const AUDIO_MAX_SIZE = 50 * 1024 * 1024;

export interface FixedAssetQuery {
  category?: string;
  adaptation?: string;
  keyword?: string;
  isActive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CreateFixedAssetOptions {
  name: string;
  category: string;
  adaptation?: string;
  tags?: string[];
  description?: string;
  width?: number;
  height?: number;
  duration?: number;
  sortOrder?: number;
}

/**
 * 固定素材服务（Task 33 SubTask 33.6）
 *
 * 管理预置的固定人物/场景/道具素材，支持：
 *   - 上传新固定素材
 *   - 替换素材（保留历史版本）
 *   - 按分类与适应情况筛选
 *   - 启用/禁用
 *   - 版本回滚
 *
 * C-01 数据所有权口径（Task 1.3）：
 *   - 读路径（list/getById/getVersions）保持共享素材库语义——固定素材是
 *     预置公共资源（人物/场景/道具/背景/音乐），供全部创作者复用，
 *     无用户私有数据字段；
 *   - 写路径（replace/rollback/updateMeta/remove）强制复合 uploadedBy
 *     owner 条件：仅上传者本人或管理员（data:all_accounts/'*'）可改，
 *     不匹配统一 404，杜绝跨用户篡改/删除他人上传的公共素材。
 */
@Injectable()
export class FixedAssetsService {
  private readonly logger = new Logger(FixedAssetsService.name);

  constructor(
    @InjectRepository(FixedAssetEntity)
    private readonly fixedAssetRepo: Repository<FixedAssetEntity>,
    private readonly minioClient: MinioClientService,
  ) {}

  /**
   * 上传新固定素材
   */
  async upload(
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    userId: string,
    options: CreateFixedAssetOptions,
  ): Promise<FixedAssetEntity> {
    this.validateFile(file);
    this.validateCategory(options.category);

    const fileType = this.inferFileType(file.mimetype);
    const ext = file.originalname.split('.').pop();
    const objectName = `fixed-assets/${options.category}/${uuidv4()}.${ext}`;

    const uploadResult = await this.minioClient.upload(objectName, file.buffer, file.mimetype);
    const thumbnailUrl = fileType === 'image' ? uploadResult : null;

    const entity = this.fixedAssetRepo.create({
      name: options.name,
      category: options.category,
      adaptation: options.adaptation || null,
      fileType,
      mimeType: file.mimetype,
      fileSize: file.size,
      storagePath: objectName,
      url: uploadResult,
      thumbnailUrl,
      tags: options.tags || [],
      width: options.width || null,
      height: options.height || null,
      duration: options.duration || null,
      description: options.description || null,
      version: 1,
      parentId: null,
      isCurrent: true,
      isActive: true,
      sortOrder: options.sortOrder || 0,
      uploadedBy: userId,
    });

    const saved = await this.fixedAssetRepo.save(entity) as unknown as FixedAssetEntity;
    this.logger.log(`Fixed asset uploaded: ${saved.id} (${saved.name})`);
    return saved;
  }

  /**
   * 替换素材（创建新版本，旧版本保留为非 current）（C-01：素材归属复合校验）
   */
  async replace(
    assetId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    actor: ScopedActor,
  ): Promise<FixedAssetEntity> {
    this.validateFile(file);

    const current = await this.ensureOwnedAsset(assetId, actor);
    if (!current) {
      throw new NotFoundException('固定素材不存在');
    }

    // 解析根版本 ID
    const rootId = current.parentId || current.id;

    // 获取当前最大版本号（版本树派生自已校验归属的 root，无需再过滤）
    const allVersions = await this.fixedAssetRepo.find({
      where: [{ id: rootId }, { parentId: rootId }],
    });
    const maxVersion = Math.max(...allVersions.map((v) => v.version), 0);

    // 旧版本全部置为非 current
    await this.fixedAssetRepo.update(
      [{ id: rootId }, { parentId: rootId }],
      { isCurrent: false },
    );

    const ext = file.originalname.split('.').pop();
    const objectName = `fixed-assets/${current.category}/${uuidv4()}.${ext}`;
    const uploadResult = await this.minioClient.upload(objectName, file.buffer, file.mimetype);

    const newVersion = this.fixedAssetRepo.create({
      name: current.name,
      category: current.category,
      adaptation: current.adaptation,
      fileType: current.fileType,
      mimeType: file.mimetype,
      fileSize: file.size,
      storagePath: objectName,
      url: uploadResult,
      thumbnailUrl: current.fileType === 'image' ? uploadResult : current.thumbnailUrl,
      tags: current.tags,
      width: current.width,
      height: current.height,
      duration: current.duration,
      description: current.description,
      version: maxVersion + 1,
      parentId: rootId,
      isCurrent: true,
      isActive: current.isActive,
      sortOrder: current.sortOrder,
      uploadedBy: actor.id,
    });

    const saved = await this.fixedAssetRepo.save(newVersion) as unknown as FixedAssetEntity;
    this.logger.log(`Fixed asset replaced: ${assetId} → v${saved.version}`);
    return saved;
  }

  /**
   * 查询固定素材列表（共享素材库语义，读路径不加 owner 过滤，见类注释 C-01 口径）
   */
  async list(query: FixedAssetQuery): Promise<{ items: FixedAssetEntity[]; total: number }> {
    const { category, adaptation, keyword, isActive, page = 1, pageSize = 20 } = query;
    const where: Record<string, unknown> = { isCurrent: true };

    if (category) where.category = category;
    if (adaptation) where.adaptation = adaptation;
    if (isActive !== undefined) where.isActive = isActive;
    if (keyword) where.name = Like(`%${keyword}%`);

    const [items, total] = await this.fixedAssetRepo.findAndCount({
      where,
      order: { sortOrder: 'ASC', createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    return { items, total };
  }

  /**
   * 获取单个固定素材（共享素材库语义，读路径，见类注释 C-01 口径）
   */
  async getById(id: string): Promise<FixedAssetEntity> {
    const asset = await this.fixedAssetRepo.findOne({ where: { id } });
    if (!asset) {
      throw new NotFoundException('固定素材不存在');
    }
    return asset;
  }

  /**
   * 获取版本历史（共享素材库语义，读路径，见类注释 C-01 口径）
   */
  async getVersions(id: string): Promise<FixedAssetEntity[]> {
    const current = await this.getById(id);
    const rootId = current.parentId || current.id;
    const versions = await this.fixedAssetRepo.find({
      where: [{ id: rootId }, { parentId: rootId }],
      order: { version: 'DESC' },
    });
    return versions;
  }

  /**
   * 回滚到指定版本（C-01：素材归属复合校验；目标版本必须属于该素材的版本树）
   */
  async rollback(assetId: string, targetVersionId: string, actor: ScopedActor): Promise<FixedAssetEntity> {
    const root = await this.ensureOwnedAsset(assetId, actor);
    const rootId = root.parentId || root.id;

    const target = await this.fixedAssetRepo.findOne({ where: { id: targetVersionId } });
    if (!target) {
      throw new NotFoundException('目标版本不存在');
    }
    // 版本必须挂在该素材的版本树下（target 自身即 root 或其 parentId 为 root），否则统一 404
    const targetRoot = target.parentId || target.id;
    if (targetRoot !== rootId) {
      throw new NotFoundException('目标版本不存在');
    }

    // 全部置为非 current
    await this.fixedAssetRepo.update(
      [{ id: rootId }, { parentId: rootId }],
      { isCurrent: false },
    );

    // 目标版本置为 current
    target.isCurrent = true;
    const saved = await this.fixedAssetRepo.save(target);
    this.logger.log(`Fixed asset rollback: ${assetId} → v${target.version}`);
    return saved;
  }

  /**
   * 更新元数据（C-01：素材归属复合校验）
   */
  async updateMeta(
    id: string,
    actor: ScopedActor,
    updates: { name?: string; adaptation?: string; description?: string; tags?: string[]; isActive?: boolean; sortOrder?: number },
  ): Promise<FixedAssetEntity> {
    const asset = await this.ensureOwnedAsset(id, actor);
    if (updates.name !== undefined) asset.name = updates.name;
    if (updates.adaptation !== undefined) asset.adaptation = updates.adaptation;
    if (updates.description !== undefined) asset.description = updates.description;
    if (updates.tags !== undefined) asset.tags = updates.tags;
    if (updates.isActive !== undefined) asset.isActive = updates.isActive;
    if (updates.sortOrder !== undefined) asset.sortOrder = updates.sortOrder;
    return this.fixedAssetRepo.save(asset);
  }

  /**
   * 删除固定素材（含所有版本）（C-01：素材归属复合校验；版本树派生自已校验的 root）
   */
  async remove(id: string, actor: ScopedActor): Promise<void> {
    const asset = await this.ensureOwnedAsset(id, actor);
    const rootId = asset.parentId || asset.id;
    const allVersions = await this.fixedAssetRepo.find({
      where: [{ id: rootId }, { parentId: rootId }],
    });
    // 删除 MinIO 中的文件
    for (const v of allVersions) {
      try {
        await this.minioClient.delete(v.storagePath);
      } catch (err) {
        this.logger.warn(`Failed to remove MinIO object: ${v.storagePath}`, err);
      }
    }
    await this.fixedAssetRepo.remove(allVersions);
    this.logger.log(`Fixed asset removed: ${id} (${allVersions.length} versions)`);
  }

  /**
   * C-01：复合 owner 条件（uploadedBy 以 FixedAssetEntity 实体定义为准）。
   * scope=ALL（data:all_accounts/'*'）不加过滤；OWN 附加 uploadedBy。
   */
  private assetCriteria(id: string, scope: ActorScope): FindOptionsWhere<FixedAssetEntity> {
    const where: FindOptionsWhere<FixedAssetEntity> = { id };
    if (!isAllScope(scope)) {
      where.uploadedBy = scope.ownerId;
    }
    return where;
  }

  /** 复合 owner 条件校验素材归属：不存在或非本人（且非管理员）统一 404（防存在性探测） */
  private async ensureOwnedAsset(id: string, actor: ScopedActor): Promise<FixedAssetEntity> {
    const asset = await this.fixedAssetRepo.findOne({
      where: this.assetCriteria(id, resolveScope(actor)),
    });
    if (!asset) {
      throw new NotFoundException('固定素材不存在');
    }
    return asset;
  }

  private validateFile(file: { originalname: string; mimetype: string; size: number }): void {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(`不支持的文件类型: ${file.mimetype}`);
    }
    const isImage = file.mimetype.startsWith('image/');
    const isVideo = file.mimetype.startsWith('video/');
    const isAudio = file.mimetype.startsWith('audio/');
    if (isImage && file.size > IMAGE_MAX_SIZE) {
      throw new BadRequestException('图片大小不能超过 20MB');
    }
    if (isVideo && file.size > VIDEO_MAX_SIZE) {
      throw new BadRequestException('视频大小不能超过 500MB');
    }
    if (isAudio && file.size > AUDIO_MAX_SIZE) {
      throw new BadRequestException('音频大小不能超过 50MB');
    }
  }

  private validateCategory(category: string): void {
    if (!ALLOWED_CATEGORIES.has(category)) {
      throw new BadRequestException(`无效的分类: ${category}，允许值: character/scene/prop/background/music`);
    }
  }

  private inferFileType(mimeType: string): 'image' | 'video' | 'audio' | 'document' {
    if (mimeType.startsWith('image/'))
      return 'image';
    if (mimeType.startsWith('video/'))
      return 'video';
    if (mimeType.startsWith('audio/'))
      return 'audio';
    return 'document';
  }
}
