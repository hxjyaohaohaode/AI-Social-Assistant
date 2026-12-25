import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LeadEntity } from '../lead.entity';

export interface LeadCaptureInput {
  platform: string;
  platformUserId: string;
  contentId?: string;
  source: 'comment' | 'dm' | 'form' | 'profile';
  content: string;
  contactInfo?: Record<string, string>;
}

@Injectable()
export class AutoLeadCaptureService {
  private readonly logger = new Logger(AutoLeadCaptureService.name);
  private readonly intentKeywords = [
    '多少钱', '价格', '怎么买', '哪里买', '购买', '下单',
    '联系方式', '加微信', '私信', '咨询', '了解一下',
    '想了解', '有兴趣', '怎么合作', '合作方式', '代理',
    '免费试用', '体验', '申请', '报名', '试听',
  ];

  constructor(
    @InjectRepository(LeadEntity)
    private readonly leadRepo: Repository<LeadEntity>,
  ) {}

  /**
   * 从评论/DM中自动识别并创建线索
   */
  async captureFromInteraction(input: LeadCaptureInput): Promise<LeadEntity | null> {
    const intentScore = this.analyzeIntent(input.content);

    if (intentScore < 30) {
      return null; // 意图太弱，不创建线索
    }

    // 跨平台去重（同一用户30天内不重复创建）
    const recentLead = await this.leadRepo
      .createQueryBuilder('lead')
      .where('lead.platform = :platform', { platform: input.platform })
      .andWhere('lead.metadata LIKE :platformUserId', {
        platformUserId: `%${input.platformUserId}%`,
      })
      .orderBy('lead.createdAt', 'DESC')
      .getOne();

    if (recentLead) {
      const daysSinceLast =
        (Date.now() - new Date(recentLead.createdAt).getTime()) / (1000 * 60 * 60 * 24);
      if (daysSinceLast < 30) {
        this.logger.log(
          `用户已有近期线索记录，跳过: platformUserId=${input.platformUserId}`,
        );
        return recentLead;
      }
    }

    const intent = intentScore >= 70 ? 'high' : intentScore >= 50 ? 'medium' : 'low';

    const lead = this.leadRepo.create({
      platform: input.platform,
      source: input.source,
      contactInfo: input.contactInfo ? JSON.stringify(input.contactInfo) : '',
      content: input.content,
      score: intentScore,
      intent,
      status: 'new',
      metadata: {
        platformUserId: input.platformUserId,
        ...(input.contentId ? { sourceUrl: `${input.platform}/content/${input.contentId}` } : {}),
      },
    });

    await this.leadRepo.save(lead);
    this.logger.log(
      `自动创建线索: platform=${input.platform}, score=${intentScore}, intent=${intent}`,
    );
    return lead;
  }

  /**
   * 批量处理评论数据，自动捕获线索
   */
  async processComments(
    comments: Array<{
      platform: string;
      contentId: string;
      commentId: string;
      commentText: string;
      authorId: string;
      authorName: string;
    }>,
  ): Promise<{ captured: number; skipped: number }> {
    let captured = 0;
    let skipped = 0;

    for (const comment of comments) {
      try {
        const lead = await this.captureFromInteraction({
          platform: comment.platform,
          platformUserId: comment.authorId,
          contentId: comment.contentId,
          source: 'comment',
          content: comment.commentText,
          contactInfo: { authorName: comment.authorName, commentId: comment.commentId },
        });
        if (lead) captured++;
        else skipped++;
      } catch (error) {
        this.logger.error(`处理评论线索失败: ${(error as Error).message}`);
        skipped++;
      }
    }

    this.logger.log(`评论线索处理完成: 捕获=${captured}, 跳过=${skipped}`);
    return { captured, skipped };
  }

  /**
   * AI意图分析（基于关键词+规则）
   */
  private analyzeIntent(text: string): number {
    let score = 0;
    const lower = text.toLowerCase();

    for (const keyword of this.intentKeywords) {
      if (lower.includes(keyword)) {
        if (['多少钱', '价格', '怎么买', '购买', '下单'].includes(keyword)) {
          score += 25; // 强购买信号
        } else if (['联系方式', '加微信', '私信'].includes(keyword)) {
          score += 20; // 留资信号
        } else {
          score += 15; // 兴趣信号
        }
      }
    }

    // 问号加分
    if (lower.includes('?') || lower.includes('？')) score += 5;

    return Math.min(score, 100);
  }
}
