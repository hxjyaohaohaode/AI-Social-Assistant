import { Injectable } from '@nestjs/common';
import { AssetEntity } from '../../database/entities/asset.entity';
import { AssetCombinationEntity } from '../../database/entities/asset-combination.entity';
import { AssetUploadService } from './services/asset-upload.service';
import { AssetQueryService } from './services/asset-query.service';
import { AssetVersionService } from './services/asset-version.service';
import { AssetCombinationService } from './services/asset-combination.service';

/**
 * 素材库主服务（协调器）
 *
 * 职责：作为 AssetsModule 对外的统一入口，对外保持原有 public API 不变，
 *      内部将不同业务子域委托给对应的子 Service。
 *
 * 拆分背景：原 assets.service.ts 单文件达 650 行，超过项目规范 300 行上限。
 * 拆分方案：
 *   - AssetUploadService     → 上传、文本素材、文件校验、分类推断、自动打标签
 *   - AssetQueryService      → 列表查询、关键词搜索、单条查询、删除、标签更新
 *   - AssetVersionService    → 上传新版本、版本历史、版本回滚
 *   - AssetCombinationService → 组合预设的 CRUD
 *
 * Controller 无需修改：所有 public 方法签名保持不变，仅内部实现改为委托调用。
 */
@Injectable()
export class AssetsService {
  constructor(
    private readonly uploadService: AssetUploadService,
    private readonly queryService: AssetQueryService,
    private readonly versionService: AssetVersionService,
    private readonly combinationService: AssetCombinationService,
  ) {}

  /**
   * 上传文件素材（Task 15 SubTask 15.1：自动分类 + 自动打标签）
   */
  async upload(
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    userId: string,
    options: {
      tags?: string[];
      category?: string;
      source?: string;
      sourceTaskId?: string;
      width?: number;
      height?: number;
      duration?: number;
      autoTag?: boolean;
      prompt?: string;
    } = {},
  ): Promise<AssetEntity> {
    return this.uploadService.upload(file, userId, options);
  }

  /**
   * 创建文本素材（如 AI 生成的文案）
   */
  async createTextAsset(
    params: {
      fileName: string;
      content: string;
      tags?: string[];
      category?: string;
      source?: string;
    },
    userId: string,
  ): Promise<AssetEntity> {
    return this.uploadService.createTextAsset(params, userId);
  }

  /**
   * 分页查询素材列表，支持按分类/类型/关键词/标签多维度筛选
   */
  async findAll(
    page = 1,
    limit = 20,
    category?: string,
    type?: string,
    keyword?: string,
    tags?: string[],
  ): Promise<{ items: AssetEntity[]; total: number }> {
    return this.queryService.findAll(page, limit, category, type, keyword, tags);
  }

  /**
   * 关键词搜索素材，支持按文件类型过滤
   */
  async search(
    keyword: string,
    page = 1,
    limit = 20,
    type?: string,
  ): Promise<{ items: AssetEntity[]; total: number }> {
    return this.queryService.search(keyword, page, limit, type);
  }

  /**
   * 按 ID 查询素材，查询失败返回 null
   */
  async getAssetById(id: string): Promise<AssetEntity | null> {
    return this.queryService.getAssetById(id);
  }

  /**
   * 删除素材：先删除 MinIO 对象，再删除数据库记录
   */
  async remove(id: string): Promise<void> {
    return this.queryService.remove(id);
  }

  /**
   * 更新资产标签（Task 15 SubTask 15.2）
   */
  async updateTags(id: string, tags: string[]): Promise<AssetEntity> {
    return this.queryService.updateTags(id, tags);
  }

  /**
   * 上传新版本（Task 15 SubTask 15.2 版本管理）
   */
  async uploadVersion(
    parentId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    userId: string,
    options: {
      tags?: string[];
      category?: string;
      source?: string;
      sourceTaskId?: string;
      width?: number;
      height?: number;
      duration?: number;
      autoTag?: boolean;
      prompt?: string;
    } = {},
  ): Promise<AssetEntity> {
    return this.versionService.uploadVersion(parentId, file, userId, options);
  }

  /**
   * 获取版本历史（Task 15 SubTask 15.2）
   */
  async getVersions(assetId: string): Promise<AssetEntity[]> {
    return this.versionService.getVersions(assetId);
  }

  /**
   * 回滚到指定版本（Task 15 SubTask 15.2）
   */
  async rollbackVersion(assetId: string, targetVersionId: string): Promise<AssetEntity> {
    return this.versionService.rollbackVersion(assetId, targetVersionId);
  }

  /**
   * 查询素材组合预设列表（Task 15 SubTask 15.3）
   */
  async findAllCombinations(
    userId: string,
    page = 1,
    limit = 20,
    keyword?: string,
  ): Promise<{ items: AssetCombinationEntity[]; total: number }> {
    return this.combinationService.findAllCombinations(userId, page, limit, keyword);
  }

  /**
   * 创建素材组合预设（Task 15 SubTask 15.3）
   */
  async createCombination(
    data: {
      name: string;
      description?: string;
      characterAssetId: string;
      sceneAssetId: string;
      propAssetIds?: string[];
      backgroundAssetId?: string;
      musicAssetId?: string;
      tags?: string[];
    },
    userId: string,
  ): Promise<AssetCombinationEntity> {
    return this.combinationService.createCombination(data, userId);
  }

  /**
   * 删除素材组合预设（Task 15 SubTask 15.3）
   */
  async deleteCombination(id: string): Promise<void> {
    return this.combinationService.deleteCombination(id);
  }
}
