import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReviewReportEntity } from './entities/review-report.entity';
import { ReviewRequestDto } from './auto-review.dto';

/**
 * 自动审片服务（Task 26）
 *
 * 设计意图：
 * - 五维度审查：屏幕合规 / 音频清晰度 / 字幕准确性 / 平台规范 / 时长质量
 * - 每维度返回 score (0-100) + issues + suggestions
 * - overallScore 为加权平均（屏幕合规 25% / 音频 20% / 字幕 15% / 平台规范 25% / 时长 15%）
 *
 * 局限性声明：
 * - 当前为基于规则 + 元数据的轻量审片，不包含真实 CV / ASR 模型推理
 * - 真实审片需对接 ffprobe / 视觉模型 / 语音识别，可通过替换 checkXxx 方法扩展
 * - 平台规范数据来自公开文档整理，[需实测验证] 各平台政策可能调整
 *
 * 信息时效：截至 2026-07-16
 */

/** 各平台规范（基于公开文档整理） */
const PLATFORM_SPECS: Record<string, {
    minDuration: number;
    maxDuration: number;
    aspectRatios: string[];
    format: string;
    recommendedDuration: [number, number];
}> = {
    douyin: {
        minDuration: 5,
        maxDuration: 60,
        aspectRatios: ['9:16'],
        format: 'mp4',
        recommendedDuration: [15, 60],
    },
    xiaohongshu: {
        minDuration: 5,
        maxDuration: 90,
        aspectRatios: ['9:16', '1:1'],
        format: 'mp4',
        recommendedDuration: [15, 90],
    },
    wechat_channel: {
        minDuration: 5,
        maxDuration: 120,
        aspectRatios: ['9:16'],
        format: 'mp4',
        recommendedDuration: [15, 120],
    },
    bilibili: {
        minDuration: 30,
        maxDuration: 600,
        aspectRatios: ['16:9'],
        format: 'mp4',
        recommendedDuration: [60, 600],
    },
};

/** 各维度权重（合计 1.0） */
const DIMENSION_WEIGHTS = {
    screenCompliance: 0.25,
    audioClarity: 0.20,
    subtitleAccuracy: 0.15,
    platformSpec: 0.25,
    durationQuality: 0.15,
};

/** 维度名称（中文） */
const DIMENSION_NAMES = {
    screenCompliance: '屏幕合规',
    audioClarity: '音频清晰度',
    subtitleAccuracy: '字幕准确性',
    platformSpec: '平台规范',
    durationQuality: '时长质量',
};

interface DimensionResult {
    name: string;
    score: number;
    issues: string[];
    suggestions: string[];
}

@Injectable()
export class AutoReviewService {
    private readonly logger = new Logger(AutoReviewService.name);

    constructor(
        @InjectRepository(ReviewReportEntity)
        private readonly reportRepo: Repository<ReviewReportEntity>,
    ) { }

    /**
     * 审查素材并生成报告
     * @param dto 请求 DTO（assetId + platform + 元数据）
     * @returns 持久化后的审片报告
     */
    async reviewAsset(dto: ReviewRequestDto): Promise<ReviewReportEntity> {
        try {
            const spec = PLATFORM_SPECS[dto.platform];
            if (!spec) {
                throw new Error(`未识别的平台: ${dto.platform}`);
            }

            // 五维度审查
            const screenCompliance = this.checkScreenCompliance(dto);
            const audioClarity = this.checkAudioClarity(dto);
            const subtitleAccuracy = this.checkSubtitleAccuracy(dto);
            const platformSpec = this.checkPlatformSpec(dto, spec);
            const durationQuality = this.checkDurationQuality(dto, spec);

            const dimensions: DimensionResult[] = [
                screenCompliance,
                audioClarity,
                subtitleAccuracy,
                platformSpec,
                durationQuality,
            ];

            // 加权平均计算总分
            const overallScore = this.calculateOverallScore(dimensions);
            const summary = this.buildSummary(overallScore, dimensions);
            const allSuggestions = dimensions.flatMap((d) => d.suggestions);

            const entity = this.reportRepo.create({
                assetId: dto.assetId,
                contentType: dto.contentType,
                platform: dto.platform,
                overallScore,
                dimensions,
                suggestions: allSuggestions,
                summary,
            });

            const saved = await this.reportRepo.save(entity);
            this.logger.log(
                `审片完成 assetId=${dto.assetId} platform=${dto.platform} score=${overallScore}`,
            );
            return saved;
        } catch (error) {
            this.logger.error(
                `审片失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /** 获取单个报告 */
    async getReport(id: string): Promise<ReviewReportEntity | null> {
        return this.reportRepo.findOne({ where: { id } });
    }

    /** 分页查询报告列表 */
    async listReports(
        page = 1,
        pageSize = 20,
        filters: { assetId?: string; platform?: string } = {},
    ): Promise<{ items: ReviewReportEntity[]; total: number }> {
        const qb = this.reportRepo
            .createQueryBuilder('r')
            .orderBy('r.createdAt', 'DESC')
            .skip((page - 1) * pageSize)
            .take(pageSize);
        if (filters.assetId) qb.andWhere('r.asset_id = :assetId', { assetId: filters.assetId });
        if (filters.platform) qb.andWhere('r.platform = :platform', { platform: filters.platform });
        const [items, total] = await qb.getManyAndCount();
        return { items, total };
    }

    // ====== 五维度检查方法 ======

    /** 1. 屏幕合规：分辨率 + 比例 */
    private checkScreenCompliance(dto: ReviewRequestDto): DimensionResult {
        const issues: string[] = [];
        const suggestions: string[] = [];
        let score = 100;

        if (dto.width && dto.height) {
            const minSide = Math.min(dto.width, dto.height);
            if (minSide < 720) {
                score -= 40;
                issues.push(`分辨率 ${dto.width}x${dto.height} 过低`);
                suggestions.push('建议提升至 720p 及以上');
            } else if (minSide < 1080) {
                score -= 15;
                issues.push(`分辨率 ${dto.width}x${dto.height} 仅为 ${minSide}p`);
                suggestions.push('推荐 1080p 及以上以获得更清晰画质');
            }
            // 比例检查
            const ratio = this.aspectRatio(dto.width, dto.height);
            const spec = PLATFORM_SPECS[dto.platform];
            if (spec && !spec.aspectRatios.includes(ratio)) {
                score -= 25;
                issues.push(`画幅比 ${ratio} 不在 ${dto.platform} 推荐列表 ${spec.aspectRatios.join('/')} 中`);
                suggestions.push(`调整为 ${spec.aspectRatios[0]} 可获更好展示效果`);
            }
        } else {
            score -= 30;
            issues.push('缺少分辨率信息');
            suggestions.push('请补充素材分辨率信息');
        }

        return {
            name: DIMENSION_NAMES.screenCompliance,
            score: Math.max(0, score),
            issues,
            suggestions,
        };
    }

    /** 2. 音频清晰度：音量、噪声、清晰度 */
    private checkAudioClarity(dto: ReviewRequestDto): DimensionResult {
        const issues: string[] = [];
        const suggestions: string[] = [];

        // 图片无需音频
        if (dto.contentType === 'image') {
            return { name: DIMENSION_NAMES.audioClarity, score: 100, issues, suggestions };
        }

        let score = 100;

        if (dto.hasAudio === false) {
            score -= 50;
            issues.push('视频无音轨');
            suggestions.push('建议添加背景音乐或配音提升观看体验');
            return { name: DIMENSION_NAMES.audioClarity, score, issues, suggestions };
        }

        if (dto.audioLevelDb !== undefined) {
            if (dto.audioLevelDb < -30) {
                score -= 30;
                issues.push(`音量过低 (${dto.audioLevelDb}dB)`);
                suggestions.push('建议将音量提升至 -16 ~ -20 dB 区间');
            } else if (dto.audioLevelDb > -6) {
                score -= 20;
                issues.push(`音量过高 (${dto.audioLevelDb}dB) 可能削波`);
                suggestions.push('建议将音量降至 -16 ~ -20 dB 区间');
            }
        }

        if (dto.audioNoiseLevelDb !== undefined && dto.audioNoiseLevelDb > -40) {
            score -= 25;
            issues.push(`背景噪声偏高 (${dto.audioNoiseLevelDb}dB)`);
            suggestions.push('建议使用降噪处理');
        }

        return {
            name: DIMENSION_NAMES.audioClarity,
            score: Math.max(0, score),
            issues,
            suggestions,
        };
    }

    /** 3. 字幕准确性：存在性、同步、错别字 */
    private checkSubtitleAccuracy(dto: ReviewRequestDto): DimensionResult {
        const issues: string[] = [];
        const suggestions: string[] = [];
        let score = 100;

        // 图片无需字幕
        if (dto.contentType === 'image') {
            return { name: DIMENSION_NAMES.subtitleAccuracy, score: 100, issues, suggestions };
        }

        if (!dto.hasSubtitle && (dto.durationSec || 0) > 15) {
            score -= 35;
            issues.push('视频时长 > 15s 但未配置字幕');
            suggestions.push('添加字幕可提升完播率与可访问性');
        }

        if (dto.subtitleText) {
            // 简单错别字检测：连续 3 个相同字符（排除语气词）
            const repeated = dto.subtitleText.match(/([\u4e00-\u9fa5])\1{2,}/g);
            const allowed = ['哈', '呵', '啊', '哦', '嗯', '呀'];
            if (repeated && !repeated.every((s: string) => allowed.includes(s[0]))) {
                score -= 15;
                const sample = repeated.slice(0, 3).join(', ');
                issues.push(`字幕疑似存在重复字符: ${sample}`);
                suggestions.push('请校对字幕内容');
            }
            // 长度检查
            if (dto.subtitleText.length > 5000) {
                score -= 10;
                issues.push('字幕文本过长，可能影响加载');
                suggestions.push('建议分段展示或精简内容');
            }
        }

        return {
            name: DIMENSION_NAMES.subtitleAccuracy,
            score: Math.max(0, score),
            issues,
            suggestions,
        };
    }

    /** 4. 平台规范：格式、比例、规范 */
    private checkPlatformSpec(
        dto: ReviewRequestDto,
        spec: typeof PLATFORM_SPECS[string],
    ): DimensionResult {
        const issues: string[] = [];
        const suggestions: string[] = [];
        let score = 100;

        // 格式
        if (dto.format && dto.format.toLowerCase() !== spec.format) {
            score -= 30;
            issues.push(`格式 ${dto.format} 不符合 ${dto.platform} 推荐 (${spec.format})`);
            suggestions.push(`请转码为 ${spec.format.toUpperCase()}/H.264`);
        }

        // 比例
        if (dto.width && dto.height) {
            const ratio = this.aspectRatio(dto.width, dto.height);
            if (!spec.aspectRatios.includes(ratio)) {
                score -= 25;
                issues.push(`画幅比 ${ratio} 不符合 ${dto.platform} 规范 (${spec.aspectRatios.join('/')})`);
                suggestions.push(`建议裁切为 ${spec.aspectRatios[0]}`);
            }
        }

        // 分辨率下限
        if (dto.width && dto.height) {
            const minSide = Math.min(dto.width, dto.height);
            if (minSide < 720) {
                score -= 25;
                issues.push(`分辨率 ${minSide}p 低于 ${dto.platform} 要求 (720p)`);
                suggestions.push('请重新生成至 720p 以上');
            }
        }

        return {
            name: DIMENSION_NAMES.platformSpec,
            score: Math.max(0, score),
            issues,
            suggestions,
        };
    }

    /** 5. 时长质量：是否在最佳范围 */
    private checkDurationQuality(
        dto: ReviewRequestDto,
        spec: typeof PLATFORM_SPECS[string],
    ): DimensionResult {
        const issues: string[] = [];
        const suggestions: string[] = [];

        if (dto.contentType === 'image' || !dto.durationSec) {
            return { name: DIMENSION_NAMES.durationQuality, score: 100, issues, suggestions };
        }

        let score = 100;
        const dur = dto.durationSec;
        const [minRec, maxRec] = spec.recommendedDuration;

        if (dur < spec.minDuration) {
            score -= 50;
            issues.push(`时长 ${dur}s 低于 ${dto.platform} 最短要求 ${spec.minDuration}s`);
            suggestions.push(`请延长至 ${spec.minDuration}s 以上`);
        } else if (dur > spec.maxDuration) {
            score -= 50;
            issues.push(`时长 ${dur}s 超过 ${dto.platform} 最长限制 ${spec.maxDuration}s`);
            suggestions.push('请剪辑或分段发布');
        } else if (dur < minRec || dur > maxRec) {
            score -= 15;
            issues.push(`时长 ${dur}s 不在推荐区间 [${minRec}, ${maxRec}]s`);
            suggestions.push(`建议调整至 ${minRec}-${maxRec}s 以获得最佳完播率`);
        } else if (dur > 60 && dur < 90) {
            // 接近临界
            score -= 5;
            suggestions.push('当前时长较佳，注意节奏把控');
        }

        return {
            name: DIMENSION_NAMES.durationQuality,
            score: Math.max(0, score),
            issues,
            suggestions,
        };
    }

    /** 计算加权平均总分 */
    private calculateOverallScore(dimensions: DimensionResult[]): number {
        const weights = [
            DIMENSION_WEIGHTS.screenCompliance,
            DIMENSION_WEIGHTS.audioClarity,
            DIMENSION_WEIGHTS.subtitleAccuracy,
            DIMENSION_WEIGHTS.platformSpec,
            DIMENSION_WEIGHTS.durationQuality,
        ];
        let total = 0;
        dimensions.forEach((d, i) => {
            total += d.score * weights[i];
        });
        return Math.round(total);
    }

    /** 生成审片摘要 */
    private buildSummary(overallScore: number, dimensions: DimensionResult[]): string {
        const totalIssues = dimensions.reduce((sum, d) => sum + d.issues.length, 0);
        const level = overallScore >= 80 ? '优秀' : overallScore >= 60 ? '合格' : '需改进';
        return `审片结果：${level}（总分 ${overallScore}/100），共发现 ${totalIssues} 项问题`;
    }

    /** 计算最大公约数获得画幅比 */
    private aspectRatio(w: number, h: number): string {
        const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
        const g = gcd(w, h);
        return `${w / g}:${h / g}`;
    }
}
