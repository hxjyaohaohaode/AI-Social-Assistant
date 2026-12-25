import { Injectable, Logger } from '@nestjs/common';

/**
 * 自动视频审片服务
 *
 * 设计意图：
 * - 画面合规审查：违规内容 / 敏感画面 / 水印遮挡
 * - 音频清晰度：音量 / 噪声 / 语音可懂度
 * - 字幕准确性：错别字 / 时间轴 / 缺失
 * - 平台规范审查：时长 / 分辨率 / 格式 / 比例
 * - 时长质量：是否过长 / 过短 / 节奏
 *
 * 局限性声明：当前为基于规则 + 元数据的轻量审片，不包含真实 CV / ASR 模型推理；
 * 真实审片需对接 ffprobe / 视觉模型 / 语音识别，可通过注入 provider 替换实现。
 */
export interface VideoMeta {
    durationSec: number;
    width: number;
    height: number;
    format: string;
    hasAudio: boolean;
    hasSubtitle: boolean;
    audioLevelDb?: number;
    audioNoiseLevelDb?: number;
    /** 字幕文本（如有） */
    subtitleText?: string;
    /** 视频中检测到的水印区域数量 */
    watermarkCount?: number;
    /** 检测到的敏感画面帧数 */
    sensitiveFrameCount?: number;
}

export type ReviewSeverity = 'pass' | 'warning' | 'fail';

export interface ReviewIssue {
    category: 'compliance' | 'audio' | 'subtitle' | 'platform' | 'duration';
    severity: ReviewSeverity;
    message: string;
    suggestion?: string;
}

export interface VideoReviewReport {
    overall: ReviewSeverity;
    issues: ReviewIssue[];
    summary: string;
    reviewedAt: string;
    meta: VideoMeta;
}

/** 各平台规范（基于 2025-09 公开文档整理，[需实测验证]） */
const PLATFORM_SPECS: Record<string, { minDuration: number; maxDuration: number; minResolution: number; aspectRatios: string[] }> = {
    douyin: { minDuration: 5, maxDuration: 900, minResolution: 720, aspectRatios: ['9:16', '1:1', '16:9'] },
    xiaohongshu: { minDuration: 5, maxDuration: 300, minResolution: 720, aspectRatios: ['9:16', '3:4', '1:1'] },
    wechat_channel: { minDuration: 3, maxDuration: 1800, minResolution: 720, aspectRatios: ['9:16', '16:9', '1:1'] },
};

@Injectable()
export class VideoReviewService {
    private readonly logger = new Logger(VideoReviewService.name);

    /**
     * 执行审片：综合所有维度输出报告
     * @param meta 视频元数据（由调用方通过 ffprobe 等方式预采集）
     * @param platform 目标平台
     */
    async review(meta: VideoMeta, platform: string = 'douyin'): Promise<VideoReviewReport> {
        try {
            const issues: ReviewIssue[] = [];
            issues.push(...this.checkCompliance(meta));
            issues.push(...this.checkAudio(meta));
            issues.push(...this.checkSubtitle(meta));
            issues.push(...this.checkPlatform(meta, platform));
            issues.push(...this.checkDuration(meta, platform));

            const overall = this.computeOverall(issues);
            const summary = this.buildSummary(overall, issues);
            return {
                overall,
                issues,
                summary,
                reviewedAt: new Date().toISOString(),
                meta,
            };
        } catch (error) {
            this.logger.error(`审片失败: ${(error as Error).message}`, (error as Error).stack);
            return {
                overall: 'fail',
                issues: [{ category: 'compliance', severity: 'fail', message: `审片异常: ${(error as Error).message}` }],
                summary: '审片过程出错',
                reviewedAt: new Date().toISOString(),
                meta,
            };
        }
    }

    private checkCompliance(meta: VideoMeta): ReviewIssue[] {
        const issues: ReviewIssue[] = [];
        if ((meta.sensitiveFrameCount || 0) > 0) {
            issues.push({
                category: 'compliance',
                severity: 'fail',
                message: `检测到 ${meta.sensitiveFrameCount} 帧敏感画面`,
                suggestion: '请替换敏感片段或重新生成',
            });
        }
        if ((meta.watermarkCount || 0) > 0) {
            issues.push({
                category: 'compliance',
                severity: 'warning',
                message: `检测到 ${meta.watermarkCount} 处水印遮挡`,
                suggestion: '建议去除水印避免平台限流',
            });
        }
        return issues;
    }

    private checkAudio(meta: VideoMeta): ReviewIssue[] {
        const issues: ReviewIssue[] = [];
        if (!meta.hasAudio) {
            issues.push({
                category: 'audio',
                severity: 'warning',
                message: '视频无音轨',
                suggestion: '建议添加背景音乐或配音提升观看体验',
            });
            return issues;
        }
        if (meta.audioLevelDb !== undefined && meta.audioLevelDb < -30) {
            issues.push({
                category: 'audio',
                severity: 'warning',
                message: `音量过低 (${meta.audioLevelDb}dB)`,
                suggestion: '建议将音量提升至 -16 ~ -20 dB 区间',
            });
        }
        if (meta.audioNoiseLevelDb !== undefined && meta.audioNoiseLevelDb > -40) {
            issues.push({
                category: 'audio',
                severity: 'warning',
                message: `背景噪声偏高 (${meta.audioNoiseLevelDb}dB)`,
                suggestion: '建议使用降噪处理',
            });
        }
        return issues;
    }

    private checkSubtitle(meta: VideoMeta): ReviewIssue[] {
        const issues: ReviewIssue[] = [];
        if (!meta.hasSubtitle && meta.durationSec > 15) {
            issues.push({
                category: 'subtitle',
                severity: 'warning',
                message: '视频时长 > 15s 但未配置字幕',
                suggestion: '添加字幕可提升完播率与可访问性',
            });
        }
        if (meta.subtitleText) {
            // 简单错别字检测：连续 3 个相同字符（排除"哈哈哈"等语气词）
            const repeated = meta.subtitleText.match(/([\u4e00-\u9fa5])\1{2,}/g);
            if (repeated && !repeated.every((s) => ['哈', '呵', '啊', '哦'].includes(s[0]))) {
                issues.push({
                    category: 'subtitle',
                    severity: 'warning',
                    message: `字幕疑似存在重复字符: ${repeated.slice(0, 3).join(', ')}`,
                    suggestion: '请校对字幕内容',
                });
            }
        }
        return issues;
    }

    private checkPlatform(meta: VideoMeta, platform: string): ReviewIssue[] {
        const issues: ReviewIssue[] = [];
        const spec = PLATFORM_SPECS[platform];
        if (!spec) {
            issues.push({
                category: 'platform',
                severity: 'warning',
                message: `未识别的平台 ${platform}，跳过规范检查`,
            });
            return issues;
        }
        const minSide = Math.min(meta.width, meta.height);
        if (minSide < spec.minResolution) {
            issues.push({
                category: 'platform',
                severity: 'fail',
                message: `分辨率 ${meta.width}x${meta.height} 低于 ${platform} 要求 (${spec.minResolution}p)`,
                suggestion: `请重新生成至 ${spec.minResolution}p 以上`,
            });
        }
        const ratio = this.aspectRatio(meta.width, meta.height);
        if (!spec.aspectRatios.includes(ratio)) {
            issues.push({
                category: 'platform',
                severity: 'warning',
                message: `画幅比 ${ratio} 不在 ${platform} 推荐列表 ${spec.aspectRatios.join('/')} 中`,
                suggestion: '调整画幅可获更好展示效果',
            });
        }
        if (meta.format && !['mp4', 'mov', 'webm'].includes(meta.format.toLowerCase())) {
            issues.push({
                category: 'platform',
                severity: 'fail',
                message: `格式 ${meta.format} 不被主流平台支持`,
                suggestion: '请转码为 MP4/H.264',
            });
        }
        return issues;
    }

    private checkDuration(meta: VideoMeta, platform: string): ReviewIssue[] {
        const issues: ReviewIssue[] = [];
        const spec = PLATFORM_SPECS[platform];
        if (!spec) return issues;
        if (meta.durationSec < spec.minDuration) {
            issues.push({
                category: 'duration',
                severity: 'fail',
                message: `时长 ${meta.durationSec}s 低于 ${platform} 最短要求 ${spec.minDuration}s`,
            });
        } else if (meta.durationSec > spec.maxDuration) {
            issues.push({
                category: 'duration',
                severity: 'fail',
                message: `时长 ${meta.durationSec}s 超过 ${platform} 最长限制 ${spec.maxDuration}s`,
                suggestion: '请剪辑或分段发布',
            });
        } else if (meta.durationSec > 120 && meta.durationSec < 180) {
            issues.push({
                category: 'duration',
                severity: 'warning',
                message: '时长接近 3 分钟，需注意节奏把控',
                suggestion: '建议在 60-90s 内完成核心信息传达',
            });
        }
        return issues;
    }

    private computeOverall(issues: ReviewIssue[]): ReviewSeverity {
        if (issues.some((i) => i.severity === 'fail')) return 'fail';
        if (issues.some((i) => i.severity === 'warning')) return 'warning';
        return 'pass';
    }

    private buildSummary(overall: ReviewSeverity, issues: ReviewIssue[]): string {
        if (overall === 'pass') return '审片通过，所有维度均符合要求';
        const failCount = issues.filter((i) => i.severity === 'fail').length;
        const warnCount = issues.filter((i) => i.severity === 'warning').length;
        if (overall === 'fail') return `审片未通过：${failCount} 项严重问题，${warnCount} 项警告`;
        return `审片通过（带警告）：${warnCount} 项警告需关注`;
    }

    private aspectRatio(w: number, h: number): string {
        const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
        const g = gcd(w, h);
        return `${w / g}:${h / g}`;
    }
}
