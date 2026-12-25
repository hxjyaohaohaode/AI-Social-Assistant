import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ContentEntity } from '../entities/content.entity';
import { ContentStatEntity } from '../entities/content-stat.entity';
import { ContentReviewEntity } from '../entities/content-review.entity';
import { PublishRecordEntity } from '../../publish/entities/publish-record.entity';
import { ContentService } from '../content.service';
import type { ScopedActor } from '../../../common/utils/actor-scope.util';

/**
 * 内容聚合服务（Task 2.2 / H-04）
 *
 * 设计意图：
 * 1. 详情页聚合端点（GET /content/:id/aggregated）的数据组装层。
 *    归属校验全部复用 ContentService 既有 owner 口径（findById /
 *    getVersions / getContentStats），本服务不自行判定数据范围。
 * 2. 多平台适配（POST /content/adapt）采用确定性模板转换而非 LLM 调用：
 *    - 适配结果是"格式转换"而非"内容重写"，模板规则可测、可复现、零外部依赖
 *    - 用户确认适配结果后由前端调用既有 POST /content 落库（multi-platform-adapt.tsx 既有链路）
 *
 * 信息时效：截至 2026-08-14
 */

/** 聚合详情响应（与前端 ContentAggregatedDetail 契约对齐） */
export interface ContentAggregatedDetail {
  content: ContentEntity;
  publishRecords: PublishRecordEntity[];
  stats: ContentStatEntity[];
  /** AI 生成历史：后端暂无按 contentId 关联的实体，真实空态返回 []（不伪造） */
  aiGenerationHistory: [];
  /** 关联选题：后端暂无内容-选题关联实体，真实空态返回 []（不伪造） */
  relatedTopics: [];
  /** 关联素材：后端暂无内容-素材关联实体，真实空态返回 []（不伪造） */
  relatedAssets: [];
  reviewRecords: ContentReviewEntity[];
  versions: Awaited<ReturnType<ContentService['getVersions']>>;
}

/** 适配平台（与前端 AdaptPlatform 一致） */
export type AdaptPlatform =
  | 'douyin'
  | 'xiaohongshu'
  | 'wechat_channel'
  | 'bilibili'
  | 'kuaishou'
  | 'weibo';

/** 适配请求体（与前端 AdaptContentParams 一致） */
export interface AdaptContentDto {
  contentId: string;
  style: 'douyin' | 'xiaohongshu' | 'wechat_channel' | 'general' | 'custom';
  /** 创意度 0-100（0=严谨保留原文，100=激进重排） */
  creativity: number;
  platforms: AdaptPlatform[];
}

/** 单平台适配结果（与前端 PlatformAdaptation 一致） */
export interface PlatformAdaptation {
  platform: AdaptPlatform;
  title: string;
  body: string;
  tags: string[];
  size: string;
  cover: string;
}

/** 平台适配模板（字段均为真实转换规则，禁止随机/mock） */
interface PlatformTemplate {
  /** 标题长度上限（超出按字符截断） */
  titleMaxChars: number;
  size: string;
  /** 封面文案建议 */
  cover: string;
  /** 话题符号风格（微博用 ## 包裹） */
  hashtagStyle: 'prefix' | 'wrapped';
}

const PLATFORM_TEMPLATES: Record<AdaptPlatform, PlatformTemplate> = {
  douyin: { titleMaxChars: 20, size: '9:16', cover: '竖版首帧定格 + 大字标题', hashtagStyle: 'prefix' },
  xiaohongshu: { titleMaxChars: 20, size: '3:4', cover: '封面首图带关键词贴纸', hashtagStyle: 'prefix' },
  wechat_channel: { titleMaxChars: 24, size: '9:16', cover: '竖版封面 + 一句话看点', hashtagStyle: 'prefix' },
  bilibili: { titleMaxChars: 50, size: '16:9', cover: '横版封面 + 左上角标题栏', hashtagStyle: 'prefix' },
  kuaishou: { titleMaxChars: 22, size: '9:16', cover: '竖版封面 + 简短标题', hashtagStyle: 'prefix' },
  weibo: { titleMaxChars: 40, size: '无固定尺寸', cover: '头图（可选）', hashtagStyle: 'wrapped' },
};

/** 高创意度时追加的引导前缀（确定性阈值映射，非随机） */
const CREATIVITY_HOOKS: ReadonlyArray<{ threshold: number; hook: string }> = [
  { threshold: 80, hook: '别再错过了！' },
  { threshold: 60, hook: '建议收藏：' },
  { threshold: 40, hook: '干货分享｜' },
];

@Injectable()
export class ContentAggregateService {
  constructor(
    private readonly contentService: ContentService,
    @InjectRepository(ContentReviewEntity)
    private readonly reviewRepo: Repository<ContentReviewEntity>,
    @InjectRepository(PublishRecordEntity)
    private readonly publishRepo: Repository<PublishRecordEntity>,
  ) {}

  /**
   * 聚合详情：一次返回 8 类关联数据。
   * owner 口径：content/versions/stats 经 ContentService 复合校验；
   * publishRecords/reviewRecords 以已通过归属校验的 contentId 为条件查询
   * （关联数据的可见性由主记录归属决定，与单条端点行为一致）。
   */
  async getAggregatedDetail(id: string, actor: ScopedActor): Promise<ContentAggregatedDetail> {
    const content = await this.contentService.findById(id, actor);
    if (!content) {
      throw new NotFoundException(`内容 ${id} 不存在`);
    }

    const [versions, stats, publishRecords, reviewRecords] = await Promise.all([
      this.contentService.getVersions(id, actor),
      this.contentService.getContentStats(id, actor),
      this.publishRepo.find({ where: { contentId: id }, order: { createdAt: 'DESC' } }),
      this.reviewRepo.find({ where: { contentId: id }, order: { reviewedAt: 'DESC' } }),
    ]);

    return {
      content,
      publishRecords,
      stats,
      aiGenerationHistory: [],
      relatedTopics: [],
      relatedAssets: [],
      reviewRecords,
      versions,
    };
  }

  /**
   * 多平台适配：确定性模板转换。
   * 归属校验：先按 owner 口径加载原文（跨用户 contentId 统一 404）。
   */
  async adaptContent(dto: AdaptContentDto, actor: ScopedActor): Promise<{ adaptations: PlatformAdaptation[] }> {
    if (!dto.platforms || dto.platforms.length === 0) {
      return { adaptations: [] };
    }
    const content = await this.contentService.findById(dto.contentId, actor);
    if (!content) {
      throw new NotFoundException(`内容 ${dto.contentId} 不存在`);
    }

    const creativity = Math.max(0, Math.min(100, dto.creativity ?? 50));
    const adaptations = dto.platforms.map((platform) =>
      this.adaptForPlatform(content, platform, creativity),
    );
    return { adaptations };
  }

  /** 单平台转换（纯函数式规则，行为可测试） */
  private adaptForPlatform(
    content: ContentEntity,
    platform: AdaptPlatform,
    creativity: number,
  ): PlatformAdaptation {
    const template = PLATFORM_TEMPLATES[platform];
    const baseTitle = (content.title || '').trim();
    const hook = CREATIVITY_HOOKS.find((h) => creativity >= h.threshold)?.hook ?? '';
    const rawTitle = hook + baseTitle;
    const title = rawTitle.length > template.titleMaxChars
      ? rawTitle.slice(0, template.titleMaxChars - 1) + '…'
      : rawTitle;

    const baseTags = (content.hashtags || []).slice(0, 5);
    const platformTag = platform.replace('_', '');
    const tags = [platformTag, ...baseTags].slice(0, 6);

    const body = this.buildBody(content.body || '', creativity, template.hashtagStyle, tags);

    return {
      platform,
      title,
      body,
      tags,
      size: template.size,
      cover: template.cover,
    };
  }

  /** 正文转换：低创意度保留原文结构；高创意度压缩为首段 + 话题行 */
  private buildBody(
    rawBody: string,
    creativity: number,
    hashtagStyle: 'prefix' | 'wrapped',
    tags: string[],
  ): string {
    const tagLine = tags
      .map((t) => (hashtagStyle === 'wrapped' ? `#${t}#` : `#${t}`))
      .join(' ');

    if (creativity < 40) {
      // 严谨模式：保留原文，仅追加话题行
      return rawBody.trim() + '\n\n' + tagLine;
    }

    // 创意模式：取首段作为钩子（确定性切分，非随机）
    const paragraphs = rawBody.split(/\n{2,}/).filter(Boolean);
    const lead = paragraphs[0] || rawBody.trim();
    return `${lead}\n\n${tagLine}`;
  }
}