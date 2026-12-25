import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LeadEntity } from '../lead.entity';
import { AutoLeadCaptureService } from './auto-lead-capture.service';

/**
 * 多渠道线索聚合服务
 * 职责：
 * 1. 统一聚合评论/私信/表单三大渠道的线索
 * 2. 复用 AutoLeadCaptureService 的意图分析能力
 * 3. 提供渠道维度统计，支撑线索来源分析
 * 支撑 12 步闭环中「线索捕获」环节的多渠道聚合
 */
@Injectable()
export class LeadAggregationService {
  private readonly logger = new Logger(LeadAggregationService.name);

  constructor(
    @InjectRepository(LeadEntity)
    private readonly leadRepo: Repository<LeadEntity>,
    private readonly captureService: AutoLeadCaptureService,
  ) {}

  /**
   * 从私信中聚合线索（批量）
   */
  async processDMs(
    messages: Array<{
      platform: string;
      senderId: string;
      senderName?: string;
      message: string;
      contentId?: string;
    }>,
  ): Promise<{ captured: number; skipped: number }> {
    let captured = 0;
    let skipped = 0;

    for (const msg of messages) {
      try {
        const lead = await this.captureService.captureFromInteraction({
          platform: msg.platform,
          platformUserId: msg.senderId,
          contentId: msg.contentId,
          source: 'dm',
          content: msg.message,
          contactInfo: msg.senderName ? { senderName: msg.senderName } : undefined,
        });
        if (lead) captured++;
        else skipped++;
      } catch (error) {
        this.logger.error(`私信线索聚合失败: ${(error as Error).message}`);
        skipped++;
      }
    }

    this.logger.log(`私信线索聚合完成: 捕获=${captured}, 跳过=${skipped}`);
    return { captured, skipped };
  }

  /**
   * 从表单提交中聚合线索（批量）
   */
  async processForms(
    forms: Array<{
      formSource: string;
      platform: string;
      name?: string;
      phone?: string;
      message: string;
      extraFields?: Record<string, unknown>;
    }>,
  ): Promise<{ captured: number; skipped: number }> {
    let captured = 0;
    let skipped = 0;

    for (const form of forms) {
      try {
        // 构建 contactInfo：仅包含已定义的字符串字段，避免 undefined 污染 Record<string, string>
        const contactInfo: Record<string, string> = { formSource: form.formSource };
        if (form.name) contactInfo.name = form.name;
        if (form.phone) contactInfo.phone = form.phone;
        if (form.extraFields) {
          for (const [key, value] of Object.entries(form.extraFields)) {
            if (typeof value === 'string') contactInfo[key] = value;
          }
        }

        const lead = await this.captureService.captureFromInteraction({
          platform: form.platform,
          platformUserId: form.phone || form.name || `form_${Date.now()}`,
          source: 'form',
          content: form.message,
          contactInfo,
        });
        if (lead) captured++;
        else skipped++;
      } catch (error) {
        this.logger.error(`表单线索聚合失败: ${(error as Error).message}`);
        skipped++;
      }
    }

    this.logger.log(`表单线索聚合完成: 捕获=${captured}, 跳过=${skipped}`);
    return { captured, skipped };
  }

  /**
   * 全渠道聚合：一次性处理评论+私信+表单
   */
  async aggregateAll(input: {
    comments?: Array<{
      platform: string;
      contentId: string;
      commentId: string;
      commentText: string;
      authorId: string;
      authorName: string;
    }>;
    dms?: Array<{
      platform: string;
      senderId: string;
      senderName?: string;
      message: string;
      contentId?: string;
    }>;
    forms?: Array<{
      formSource: string;
      platform: string;
      name?: string;
      phone?: string;
      message: string;
      extraFields?: Record<string, unknown>;
    }>;
  }): Promise<AggregationResult> {
    const commentResult = input.comments
      ? await this.captureService.processComments(input.comments)
      : { captured: 0, skipped: 0 };

    const dmResult = input.dms
      ? await this.processDMs(input.dms)
      : { captured: 0, skipped: 0 };

    const formResult = input.forms
      ? await this.processForms(input.forms)
      : { captured: 0, skipped: 0 };

    return {
      comments: commentResult,
      dms: dmResult,
      forms: formResult,
      totalCaptured: commentResult.captured + dmResult.captured + formResult.captured,
      totalSkipped: commentResult.skipped + dmResult.skipped + formResult.skipped,
    };
  }

  /**
   * 渠道维度统计：按来源渠道聚合线索数与平均评分
   */
  async getChannelStats(days = 30): Promise<ChannelStat[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const rows = await this.leadRepo
      .createQueryBuilder('lead')
      .select('lead.source', 'source')
      .addSelect('COUNT(*)', 'count')
      .addSelect('AVG(lead.score)', 'avgScore')
      .addSelect("SUM(CASE WHEN lead.status = 'converted' THEN 1 ELSE 0 END)", 'converted')
      .where('lead.createdAt >= :startDate', { startDate })
      .groupBy('lead.source')
      .orderBy('count', 'DESC')
      .getRawMany();

    return rows.map((row) => ({
      source: row.source,
      count: Number(row.count) || 0,
      avgScore: Math.round(Number(row.avgScore) || 0),
      converted: Number(row.converted) || 0,
      conversionRate:
        Number(row.count) > 0
          ? Math.round((Number(row.converted) / Number(row.count)) * 1000) / 10
          : 0,
    }));
  }

  /**
   * 平台维度统计：按平台聚合线索数
   */
  async getPlatformStats(days = 30): Promise<PlatformStat[]> {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const rows = await this.leadRepo
      .createQueryBuilder('lead')
      .select('lead.platform', 'platform')
      .addSelect('COUNT(*)', 'count')
      .addSelect('AVG(lead.score)', 'avgScore')
      .where('lead.createdAt >= :startDate', { startDate })
      .groupBy('lead.platform')
      .orderBy('count', 'DESC')
      .getRawMany();

    return rows.map((row) => ({
      platform: row.platform,
      count: Number(row.count) || 0,
      avgScore: Math.round(Number(row.avgScore) || 0),
    }));
  }
}

/** 聚合结果 */
export interface AggregationResult {
  comments: { captured: number; skipped: number };
  dms: { captured: number; skipped: number };
  forms: { captured: number; skipped: number };
  totalCaptured: number;
  totalSkipped: number;
}

/** 渠道统计 */
export interface ChannelStat {
  source: string;
  count: number;
  avgScore: number;
  converted: number;
  conversionRate: number;
}

/** 平台统计 */
export interface PlatformStat {
  platform: string;
  count: number;
  avgScore: number;
}
