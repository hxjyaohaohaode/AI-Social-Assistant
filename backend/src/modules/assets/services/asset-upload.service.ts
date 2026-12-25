import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AssetEntity } from '../../../database/entities/asset.entity';
import { MinioClientService } from '../minio-client.service';
import { v4 as uuidv4 } from 'uuid';
// 漏洞3修复：注入 FileValidationService，提供 MIME + 魔术字节双重校验 + 文件名净化
import { FileValidationService } from './file-validation.service';

/**
 * 文件大小限制（按文件类型分级）
 * 漏洞3修复：MIME 白名单与魔术字节校验已迁移到 FileValidationService
 */
const IMAGE_MAX_SIZE = 20 * 1024 * 1024;
const VIDEO_MAX_SIZE = 500 * 1024 * 1024;
const AUDIO_MAX_SIZE = 50 * 1024 * 1024;

/**
 * 素材分类关键词字典（Task 15 SubTask 15.1）
 *
 * 设计意图：用户上传时若未显式选择 category，后端根据文件名关键词自动推断分类。
 * 匹配规则：文件名（小写）中出现任一关键词，则归入对应分类；都不匹配则按文件类型降级。
 */
const CATEGORY_KEYWORD_DICT: Record<string, string[]> = {
    character: ['人物', '人像', 'portrait', 'character', 'girl', 'boy', 'woman', 'man', 'face', 'avatar', '模特', '主播'],
    scene: ['场景', 'scene', '室内', 'indoor', '室外', 'outdoor', '房间', 'room', '街道', 'street', '城市', 'city', '风景', 'landscape'],
    prop: ['道具', 'prop', '产品', 'product', '物品', 'item', 'goods', 'merchandise', '器物'],
    background: ['背景', 'background', 'wallpaper', '壁纸', '底图', 'bg'],
    music: ['音乐', 'music', 'bgm', '配乐', '音效', 'sound', 'audio', 'song', 'track'],
};

/**
 * category 前缀白名单（P1，2026-08）：
 * category 会作为 MinIO 对象名的一级前缀（`{category}/{uuid}.{ext}`），
 * 必须限制为字母/数字/下划线/连字符的 1-32 位字符串，
 * 防止 `../` 路径遍历或特殊字符注入对象存储键。
 */
const CATEGORY_PATTERN = /^[\w-]{1,32}$/;

/**
 * 素材上传子服务
 *
 * 职责：
 *   - 文件上传（upload）
 *   - 文本素材创建（createTextAsset）
 *   - 文件类型与大小校验（漏洞3修复：委托给 FileValidationService）
 *   - 文件分类推断与自动打标签
 *
 * 设计意图：从 AssetsService 中拆分出"上传链路"相关逻辑，主 Service 仅负责协调。
 *
 * 漏洞3修复说明（2026-07-19）：
 *   原有 validateFile 仅校验 MIME 字符串与文件大小，无法防御 Content-Type 伪造攻击。
 *   现委托给 FileValidationService，实现 MIME + 魔术字节双重校验 + 文件名净化 + 病毒扫描钩子。
 */
@Injectable()
export class AssetUploadService {
    private readonly logger = new Logger(AssetUploadService.name);

    constructor(
        @InjectRepository(AssetEntity)
        private readonly assetRepo: Repository<AssetEntity>,
        private readonly minioClient: MinioClientService,
        // 漏洞3修复：注入文件校验服务
        private readonly fileValidationService: FileValidationService,
    ) { }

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
        try {
            // 漏洞3修复：使用 FileValidationService 进行完整校验
            // 校验内容：MIME 白名单 + 魔术字节双重校验 + 文件名净化 + 病毒扫描钩子
            // 返回净化后的安全文件名，防止路径遍历与特殊字符注入
            const safeFileName = this.fileValidationService.validateFile(file);

            // 文件大小校验（保留原有逻辑，按文件类型分级限制）
            this.validateFileSize(file.size, file.mimetype);

            // P1（2026-08）：category 前缀白名单枚举校验（对象名一级前缀，防路径遍历/注入）
            this.validateCategory(options.category);

            // Task 15 SubTask 15.1：自动分类（使用净化后的文件名）
            const category = options.category || this.inferCategory(safeFileName, file.mimetype);
            const ext = safeFileName.split('.').pop();
            const objectName = `${category || 'general'}/${uuidv4()}.${ext}`;
            const url = await this.minioClient.upload(objectName, file.buffer, file.mimetype);

            const fileType = this.getFileType(file.mimetype);

            // 自动打标签：基于 prompt 关键词字典匹配预设分类标签
            const finalTags = options.autoTag
                ? this.autoTag(options.prompt || '', options.tags || [])
                : (options.tags || []);

            const asset = this.assetRepo.create({
                // 漏洞3修复：存储净化后的安全文件名，而非原始文件名
                fileName: safeFileName,
                fileType,
                mimeType: file.mimetype,
                fileSize: file.size,
                storagePath: objectName,
                url,
                tags: finalTags,
                category: category || 'general',
                source: options.source,
                sourceTaskId: options.sourceTaskId,
                width: options.width,
                height: options.height,
                duration: options.duration,
                uploadedBy: userId,
                // Task 15 SubTask 15.3：新上传资产默认为主版本
                version: 1,
                parentAssetId: null,
                isCurrent: true,
            });

            return this.assetRepo.save(asset);
        } catch (error) {
            if (error instanceof BadRequestException) throw error;
            this.logger.error(`上传资产失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /**
     * 自动分类推断（Task 15 SubTask 15.1）
     *
     * 匹配优先级：
     *   1. 文件名关键词命中字典 → 对应分类
     *   2. 都未命中：音频 → music，视频 → scene，图片 → scene（默认作为场景素材）
     */
    private inferCategory(fileName: string, mimeType: string): string {
        const lowerName = fileName.toLowerCase();
        for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORD_DICT)) {
            if (keywords.some((kw) => lowerName.includes(kw.toLowerCase()))) {
                return cat;
            }
        }
        if (mimeType.startsWith('audio/')) return 'music';
        if (mimeType.startsWith('video/')) return 'scene';
        if (mimeType.startsWith('image/')) return 'scene';
        return 'general';
    }

    /** 校验 category 前缀合法性（P1，2026-08），非法抛 400 */
    private validateCategory(category: string | undefined): void {
        if (category !== undefined && !CATEGORY_PATTERN.test(category)) {
            throw new BadRequestException(
                `非法的素材分类 "${category}"：仅允许字母、数字、下划线、连字符，长度 1-32`,
            );
        }
    }

    /**
     * 自动打标签：基于 prompt 关键词字典匹配预设分类标签
     *
     * 设计意图：AI 生成素材入库时，自动识别内容分类，便于后续检索与分组。
     * 采用简单关键词字典实现，无需调用外部 AI 服务，零成本、低延迟、可预测。
     */
    private autoTag(prompt: string, existingTags: string[]): string[] {
        const dict: Record<string, string[]> = {
            '人物': ['person', 'girl', 'boy', 'woman', 'man', 'portrait', 'face', '人物', '女孩', '男孩', '女人', '男人', '肖像', '人脸'],
            '风景': ['landscape', 'nature', 'sky', 'mountain', 'sea', 'ocean', 'forest', 'sunset', 'sunrise', '风景', '自然', '天空', '山', '海', '森林', '日落', '日出'],
            '美食': ['food', 'dish', 'meal', 'cuisine', 'dessert', 'fruit', '美食', '菜肴', '餐', '甜品', '水果'],
            '产品': ['product', 'merchandise', 'goods', 'item', '产品', '商品', '物品'],
            '场景': ['scene', 'indoor', 'outdoor', 'room', 'street', 'city', '场景', '室内', '室外', '房间', '街道', '城市'],
            '动物': ['animal', 'cat', 'dog', 'bird', 'fish', 'horse', '动物', '猫', '狗', '鸟', '鱼', '马'],
            '动漫': ['anime', 'cartoon', 'animation', 'manga', '动漫', '卡通', '漫画'],
            '抽象': ['abstract', 'art', 'design', 'pattern', 'geometric', '抽象', '艺术', '设计', '图案', '几何'],
        };
        const lower = prompt.toLowerCase();
        const matched: string[] = [];
        for (const [tag, keywords] of Object.entries(dict)) {
            if (keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
                matched.push(tag);
            }
        }
        return Array.from(new Set([...existingTags, ...matched]));
    }

    /**
     * 创建文本素材（如 AI 生成的文案）
     *
     * 设计意图：与 upload（multipart 文件上传）互补，支持纯文本内容直接存入素材库。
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
        const MAX_TEXT_SIZE = 100 * 1024; // 100KB，防止超大文本滥用

        if (!params.content || params.content.trim().length === 0) {
            throw new BadRequestException('文本内容不能为空');
        }

        // P1（2026-08）：category 前缀白名单校验（对象名一级前缀）
        this.validateCategory(params.category);

        const buffer = Buffer.from(params.content, 'utf-8');
        if (buffer.length > MAX_TEXT_SIZE) {
            throw new BadRequestException(
                `文本内容超出大小限制: ${(buffer.length / 1024).toFixed(1)}KB，最大允许 ${MAX_TEXT_SIZE / 1024}KB`,
            );
        }

        try {
            const safeFileName = params.fileName.endsWith('.txt')
                ? params.fileName
                : `${params.fileName}.txt`;
            const objectName = `${params.category || 'text'}/${uuidv4()}.txt`;
            const url = await this.minioClient.upload(objectName, buffer, 'text/plain');

            const asset = this.assetRepo.create({
                fileName: safeFileName,
                fileType: 'document',
                mimeType: 'text/plain',
                fileSize: buffer.length,
                storagePath: objectName,
                url,
                tags: params.tags || [],
                category: params.category || 'text',
                source: params.source,
                uploadedBy: userId,
            });

            this.logger.log(`文本素材已创建: ${safeFileName}, size=${buffer.length}B, by=${userId}`);
            return this.assetRepo.save(asset);
        } catch (error) {
            if (error instanceof BadRequestException) throw error;
            this.logger.error(`创建文本素材失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /**
     * 文件大小校验（漏洞3修复：MIME 与魔术字节校验已迁移到 FileValidationService）
     *
     * 设计意图：按文件类型分级限制大小，避免单一阈值导致大视频无法上传或小图片滥用带宽。
     */
    validateFileSize(size: number, mimeType: string): void {
        const fileType = this.getFileType(mimeType);
        if (fileType === 'image' && size > IMAGE_MAX_SIZE) {
            throw new BadRequestException(
                `图片文件大小超出限制: ${(size / 1024 / 1024).toFixed(1)}MB，最大允许 20MB`,
            );
        }

        if (fileType === 'video' && size > VIDEO_MAX_SIZE) {
            throw new BadRequestException(
                `视频文件大小超出限制: ${(size / 1024 / 1024).toFixed(1)}MB，最大允许 500MB`,
            );
        }

        if (fileType === 'audio' && size > AUDIO_MAX_SIZE) {
            throw new BadRequestException(
                `音频文件大小超出限制: ${(size / 1024 / 1024).toFixed(1)}MB，最大允许 50MB`,
            );
        }
    }

    /**
     * 根据 MIME 类型推断文件大类（image/video/audio/document）
     */
    getFileType(mimeType: string): string {
        if (mimeType.startsWith('image/')) return 'image';
        if (mimeType.startsWith('video/')) return 'video';
        if (mimeType.startsWith('audio/')) return 'audio';
        return 'document';
    }
}
