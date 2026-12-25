import { Injectable, Logger } from '@nestjs/common';

interface ContentDNA {
  titleLength: number;
  hasQuestionTitle: boolean;
  hasNumberTitle: boolean;
  hasEmoji: boolean;
  bodyLength: number;
  hashTagCount: number;
  contentType: string;
  platform: string;
  style: string;
}

/**
 * ContentFeedbackService — 内容反馈与 DNA 提取服务。
 *
 * 设计意图：
 * 1. 提取内容 DNA 特征（标题/正文/标签等结构化特征）
 * 2. 基于发布效果回写 DNA 权重（用于优化后续生成策略）
 *
 * 注：归因模块（attribution）已下线，原基于归因数据的效果评估逻辑已移除。
 * 当前版本仅保留 DNA 提取能力，效果回写为 no-op，等待后续接入新的数据源。
 */
@Injectable()
export class ContentFeedbackService {
  private readonly logger = new Logger(ContentFeedbackService.name);

  /**
   * 提取内容DNA
   */
  extractDNA(content: Record<string, unknown>): ContentDNA {
    const title = (content.title as string) || '';
    const body = (content.body as string) || '';
    const tags = ((content.tags || content.hashtags) as string[]) || [];

    return {
      titleLength: title.length,
      hasQuestionTitle: title.includes('?') || title.includes('？') || title.includes('吗'),
      hasNumberTitle: /\d/.test(title),
      hasEmoji: /[\u{1F300}-\u{1F9FF}]/u.test(title),
      bodyLength: body.length,
      hashTagCount: tags.length,
      contentType: (content.contentType as string) || 'video',
      platform: (content.platform as string) || 'douyin',
      style: (content.style as string) || 'default',
    };
  }

  /**
   * 根据内容效果更新DNA权重
   *
   * 注：归因模块已下线，原基于归因数据的效果评估逻辑已移除。
   * 当前为占位实现：仅提取 DNA 并记录日志，不再回写权重。
   */
  async updateDNAWeights(
    contentId: string,
    content: Record<string, unknown>,
  ): Promise<void> {
    try {
      const dna = this.extractDNA(content);
      this.logger.log(
        `内容反馈（占位）: contentId=${contentId}, dna=${JSON.stringify(dna)}。` +
          `归因模块已下线，权重回写暂不执行，等待接入新的数据源。`,
      );
    } catch (error) {
      this.logger.error(`更新DNA权重失败: ${(error as Error).message}`);
    }
  }

  /**
   * 获取高效果内容DNA特征
   *
   * 注：归因模块已下线，无法基于 ROI 排序提取 Top DNA，当前返回空数组。
   */
  async getTopDNA(
    _limit = 10,
  ): Promise<
    Array<{ dna: ContentDNA; avgEngagementRate: number; sampleCount: number }>
  > {
    return [];
  }
}
