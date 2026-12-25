/**
 * 素材上传服务
 *
 * 设计意图：
 *   1. 本地文件存储：保存到 uploads/smart-assets/{userId}/ 目录，文件名 UUID 防冲突
 *   2. 文件哈希：SHA-256 计算文件指纹，支持去重与秒传判断
 *   3. 缩略图生成（P1-10.1 + P1-10.2 已实化）：
 *      - 图片：使用 sharp 生成 200x200 webp 缩略图
 *      - 视频：使用 ffmpeg 抽帧（第 1 秒）+ sharp 处理为 200x200 webp
 *   4. OSS 上传：预留接口，由 StorageModule 的 OssService 实现
 *
 * 信息时效：截至 2026-07-30
 */
import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DeepPartial } from 'typeorm';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { SmartAssetEntity } from '../entities/smart-asset.entity';
// P1-10.1 + P1-10.2：引入 ThumbnailService 替换"复制原图"占位
import { ThumbnailService } from '../../assets/services/thumbnail.service';
// P1（2026-08）：复用 AssetsModule 的 FileValidationService 做魔术字节校验，
// 防止伪造 Content-Type 上传可执行/脚本文件
import { FileValidationService } from '../../assets/services/file-validation.service';
// P1-10.3：引入 OssService 替换"返回 null"占位，启用真实 OSS 上传
import { OssService } from '../../storage/oss.service';

/** 允许的文件 MIME 类型 */
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/quicktime',
]);

const IMAGE_MAX_SIZE = 20 * 1024 * 1024; // 20MB
const VIDEO_MAX_SIZE = 500 * 1024 * 1024; // 500MB

/** 上传结果 */
export interface UploadResult {
  entity: SmartAssetEntity;
  /** 是否命中去重（哈希已存在） */
  duplicated: boolean;
}

@Injectable()
export class AssetUploadService {
  private readonly logger = new Logger(AssetUploadService.name);
  /** 上传根目录（相对于 cwd） */
  private readonly uploadRoot = path.join(process.cwd(), 'uploads', 'smart-assets');

  constructor(
    @InjectRepository(SmartAssetEntity)
    private readonly assetRepo: Repository<SmartAssetEntity>,
    // P1-10：注入缩略图生成服务（sharp + ffmpeg）
    private readonly thumbnailService: ThumbnailService,
    // P1（2026-08）：注入文件校验服务（魔术字节校验），由 AssetsModule 导出
    private readonly fileValidationService: FileValidationService,
    // P1-10.3：注入 OssService（@Global），用于真实 OSS 上传
    private readonly ossService: OssService,
  ) {}

  /**
   * 上传素材文件
   * @param file Multer 文件对象
   * @param userId 用户 ID
   * @param type 素材类型
   * @param source 来源
   * @param metadata 元数据
   */
  async uploadFile(
    file: Express.Multer.File,
    userId: string,
    type: 'image' | 'video',
    source: 'upload' | 'ai_generated' | 'imported' = 'upload',
    metadata?: Record<string, unknown>,
  ): Promise<UploadResult> {
    try {
      this.validateFile(file, type);

      // 计算文件哈希，检查是否已存在
      const fileHash = this.calculateFileHash(file.buffer);
      const existing = await this.assetRepo.findOne({ where: { fileHash, userId } });
      if (existing) {
        this.logger.log(`文件哈希命中去重: ${fileHash}`);
        return { entity: existing, duplicated: true };
      }

      // 保存文件到本地
      const ext = path.extname(file.originalname) || this.getDefaultExt(type, file.mimetype);
      const fileName = `${uuidv4()}${ext}`;
      const userDir = path.join(this.uploadRoot, userId);
      const filePath = path.join(userDir, fileName);
      const relativePath = path.join('uploads', 'smart-assets', userId, fileName);

      await this.ensureDir(userDir);
      await fs.writeFile(filePath, file.buffer);

      // 生成缩略图（降级策略）
      const thumbnailPath = await this.generateThumbnail(
        file.buffer,
        userDir,
        fileName,
        type,
      );
      const relativeThumb = thumbnailPath
        ? path.join('uploads', 'smart-assets', userId, path.basename(thumbnailPath))
        : null;

      // 创建实体记录（使用 DeepPartial 显式类型注解，避免 create 重载推断为数组）
      const entityLike: DeepPartial<SmartAssetEntity> = {
        userId,
        type,
        filePath: relativePath,
        thumbnailPath: relativeThumb,
        ossKey: null,
        fileHash,
        metadata: metadata || {},
        status: 'active',
        source,
      };
      const entity = this.assetRepo.create(entityLike);
      const saved = await this.assetRepo.save(entity);

      this.logger.log(`素材上传成功: ${saved.id} (${type})`);
      return { entity: saved, duplicated: false };
    } catch (error) {
      this.logger.error(`素材上传失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /** 校验文件类型与大小 */
  private validateFile(file: Express.Multer.File, type: 'image' | 'video'): void {
    if (!file || !file.buffer) {
      throw new BadRequestException('文件不能为空');
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(`不支持的文件类型: ${file.mimetype}`);
    }
    const maxSize = type === 'image' ? IMAGE_MAX_SIZE : VIDEO_MAX_SIZE;
    if (file.size > maxSize) {
      throw new BadRequestException(
        `文件大小超过限制: ${type} 最大 ${maxSize / 1024 / 1024}MB`,
      );
    }
    // P1（2026-08）：魔术字节校验——仅凭 MIME 白名单不可靠（Content-Type 可伪造），
    // 复用 FileValidationService（MIME+魔术字节+文件名校验），失败抛 400
    this.fileValidationService.validateFile({
      originalname: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
      buffer: file.buffer,
    });
  }

  /** 计算文件 SHA-256 哈希 */
  private calculateFileHash(buffer: Buffer): string {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  /**
   * 生成缩略图（P1-10.1 + P1-10.2 已实化）
   *
   * 实现：
   *   - 图片：sharp 生成 200x200 webp
   *   - 视频：ffmpeg 抽帧 + sharp 处理为 200x200 webp
   *
   * 失败降级：仍返回 null，不阻塞主上传流程（缩略图为辅助信息）
   */
  private async generateThumbnail(
    buffer: Buffer,
    userDir: string,
    fileName: string,
    type: 'image' | 'video',
  ): Promise<string | null> {
    try {
      const thumbBuffer =
        type === 'image'
          ? await this.thumbnailService.generateImageThumbnail(buffer)
          : await this.thumbnailService.generateVideoThumbnail(buffer);
      // 缩略图统一使用 webp 格式，文件名替换扩展名
      const baseName = fileName.replace(/\.[^.]+$/, '');
      const thumbName = `thumb_${baseName}.webp`;
      const thumbPath = path.join(userDir, thumbName);
      await fs.writeFile(thumbPath, thumbBuffer);
      return thumbPath;
    } catch (error) {
      this.logger.warn(`缩略图生成失败，降级为 null: ${(error as Error).message}`);
      return null;
    }
  }

  /** 确保目录存在 */
  private async ensureDir(dir: string): Promise<void> {
    await fs.mkdir(dir, { recursive: true });
  }

  /** 根据类型和 mimetype 获取默认扩展名 */
  private getDefaultExt(type: 'image' | 'video', mimetype: string): string {
    const extMap: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/gif': '.gif',
      'image/webp': '.webp',
      'video/mp4': '.mp4',
      'video/quicktime': '.mov',
    };
    return extMap[mimetype] || (type === 'image' ? '.jpg' : '.mp4');
  }

  /**
   * OSS 上传（P1-10.3 已实化）
   *
   * 设计意图：原为返回 null 的占位接口，现委托给全局 OssService 完成真实上传。
   *   OSS_* 配置缺失时 OssService 采用懒初始化（2026-08-22）：
   *   应用可正常启动，但本调用会抛出明确错误（fail-closed @ use-site）。
   *
   * @param filePath 本地文件路径
   * @param mimeType MIME 类型
   * @returns OSS 上的可访问 URL；上传失败抛异常（不再返回 null 占位）
   */
  async uploadToOSS(filePath: string, mimeType: string): Promise<string> {
    const buffer = await fs.readFile(filePath);
    const key = `smart-assets/${path.basename(filePath)}`;
    return this.ossService.upload(buffer, key, mimeType);
  }

  /**
   * 删除本地文件
   * 用于彻底删除素材时清理磁盘文件
   */
  async deleteLocalFile(relativePath: string): Promise<void> {
    try {
      const absPath = path.join(process.cwd(), relativePath);
      await fs.unlink(absPath);
    } catch (error) {
      this.logger.warn(`删除本地文件失败（可能已不存在）: ${relativePath}`);
    }
  }
}
