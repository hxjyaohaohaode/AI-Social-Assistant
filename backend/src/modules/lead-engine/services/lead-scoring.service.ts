import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type FindOptionsWhere } from 'typeorm';
import { LeadEntity } from '../lead.entity';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { resolveScope, isAllScope } from '../../../common/utils/actor-scope.util';
import type { ScopedActor } from '../../../common/utils/actor-scope.util';

/**
 * AI 线索评分模型
 * 职责：
 * 1. 基于 BANT 模型（预算/权限/需求/时机）多维度评估线索质量
 * 2. 调用 LLM 分析线索内容，输出结构化评分与理由
 * 3. 结合联系方式完整度、平台权重等辅助因子综合评分
 * 4. 批量评分支持，自动筛选高分线索
 * 支撑 12 步闭环中「线索捕获」环节的智能评分
 */
@Injectable()
export class LeadScoringService {
  private readonly logger = new Logger(LeadScoringService.name);

  /** 各维度权重（总和=1.0） */
  private static readonly DIMENSION_WEIGHTS = {
    intent: 0.3,
    need: 0.25,
    budget: 0.15,
    authority: 0.15,
    timeline: 0.15,
  };

  /** 评分模型版本（Task 4.2：因子快照追溯用，权重调整时递增） */
  private static readonly MODEL_VERSION = 'bant-v1';

  /** 转化回流分值调整幅度（Task 4.2 第 8 跳：正向加分 / 负向减分） */
  private static readonly POSITIVE_FEEDBACK_DELTA = 10;
  private static readonly NEGATIVE_FEEDBACK_DELTA = 10;

  constructor(
    @InjectRepository(LeadEntity)
    private readonly leadRepo: Repository<LeadEntity>,
    private readonly llmRouter: LLMRouterService,
  ) {}

  /**
   * 对单条线索进行 AI 多维度评分
   */
  async scoreLead(leadId: string, actor?: ScopedActor): Promise<LeadScoreResult> {
    const lead = await this.findLead(leadId, actor);

    try {
      const prompt = this.buildScoringPrompt(lead);
      const { content } = await this.llmRouter.chat(prompt, { tier: 'pro', maxTokens: 2048 });
      const parsed = this.parseScoringResult(content);

      const contactBonus = this.calcContactBonus(lead);
      const totalScore = this.calcTotalScore(parsed.dimensions, contactBonus);
      const intent = this.scoreToIntent(totalScore);

      await this.updateLeadScore(lead, totalScore, intent, {
        dimensions: parsed.dimensions,
        contactBonus,
        reasoning: parsed.reasoning,
      });

      this.logger.log(
        `线索评分完成: ${leadId}, 总分=${totalScore}, 意图=${intent}`,
      );
      return {
        leadId,
        totalScore,
        intent,
        dimensions: parsed.dimensions,
        contactBonus,
        reasoning: parsed.reasoning,
      };
    } catch (error) {
      this.logger.error(`AI 评分失败: ${leadId}, ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 批量评分：对指定条件下的未评分线索进行 AI 评分
   */
  async batchScore(options?: {
    platform?: string;
    source?: string;
    limit?: number;
  }): Promise<{ scored: number; failed: number; highScoreLeads: string[] }> {
    const limit = Math.min(options?.limit ?? 50, 200);
    const qb = this.leadRepo
      .createQueryBuilder('lead')
      .where('lead.score = 0')
      .orderBy('lead.createdAt', 'DESC')
      .take(limit);
    if (options?.platform) qb.andWhere('lead.platform = :platform', { platform: options.platform });
    if (options?.source) qb.andWhere('lead.source = :source', { source: options.source });

    const leads = await qb.getMany();
    let scored = 0;
    let failed = 0;
    const highScoreLeads: string[] = [];

    for (const lead of leads) {
      try {
        const result = await this.scoreLead(lead.id);
        scored++;
        if (result.totalScore >= 70) highScoreLeads.push(lead.id);
      } catch (error) {
        this.logger.error(`批量评分失败: lead=${lead.id}, ${(error as Error).message}`);
        failed++;
      }
    }

    this.logger.log(`批量评分完成: 评分=${scored}, 失败=${failed}, 高分=${highScoreLeads.length}`);
    return { scored, failed, highScoreLeads };
  }

  /**
   * 查询高分线索列表（用于自动转化筛选）
   */
  async findHighScoreLeads(
    threshold = 70,
    limit = 50,
  ): Promise<LeadEntity[]> {
    return this.leadRepo
      .createQueryBuilder('lead')
      .where('lead.score >= :threshold', { threshold })
      .andWhere('lead.status = :status', { status: 'new' })
      .orderBy('lead.score', 'DESC')
      .take(limit)
      .getMany();
  }

  /**
   * 构建 AI 评分提示词（BANT 多维度模型）
   */
  private buildScoringPrompt(lead: LeadEntity): string {
    return `你是客户线索质量评估专家。请基于 BANT 模型对以下线索进行多维度评分。

线索信息：
- 来源渠道：${lead.source}
- 平台：${lead.platform}
- 线索内容：${lead.content}
- 联系方式：${lead.contactInfo || '未提供'}

评分维度（每项 0-100 分）：
1. intent（购买意图）：线索表达的购买/合作意愿强度
2. need（需求匹配）：线索需求与产品/服务的匹配度
3. budget（预算线索）：线索中透露的预算或消费能力信号
4. authority（决策权限）：线索发送者的决策角色推断
5. timeline（时间紧迫性）：线索中体现的时间要求

请按以下JSON格式输出：
{
  "dimensions": {
    "intent": 0-100,
    "need": 0-100,
    "budget": 0-100,
    "authority": 0-100,
    "timeline": 0-100
  },
  "reasoning": "评分理由（100字以内）"
}

只输出JSON，不要其他内容。`;
  }

  /**
   * 解析 AI 评分结果
   */
  private parseScoringResult(content: string): {
    dimensions: ScoreDimensions;
    reasoning: string;
  } {
    try {
      const jsonStr = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(jsonStr);
      return {
        dimensions: {
          intent: this.clamp(parsed.dimensions?.intent),
          need: this.clamp(parsed.dimensions?.need),
          budget: this.clamp(parsed.dimensions?.budget),
          authority: this.clamp(parsed.dimensions?.authority),
          timeline: this.clamp(parsed.dimensions?.timeline),
        },
        reasoning: parsed.reasoning || '',
      };
    } catch {
      this.logger.warn('解析评分结果失败，使用默认值');
      return {
        dimensions: { intent: 50, need: 50, budget: 30, authority: 30, timeline: 30 },
        reasoning: 'AI 评分解析失败，使用默认中位值',
      };
    }
  }

  /**
   * 计算联系方式完整度加分（0-10 分）
   */
  private calcContactBonus(lead: LeadEntity): number {
    if (!lead.contactInfo) return 0;
    let bonus = 0;
    if (/1[3-9]\d{9}/.test(lead.contactInfo)) bonus += 5;
    if (lead.contactInfo.includes('微信') || lead.contactInfo.includes('wechat')) bonus += 3;
    if (lead.contactInfo.includes('@')) bonus += 2;
    return Math.min(bonus, 10);
  }

  /**
   * 计算总分（加权平均 + 联系方式加分）
   */
  private calcTotalScore(dims: ScoreDimensions, contactBonus: number): number {
    const w = LeadScoringService.DIMENSION_WEIGHTS;
    const weighted =
      dims.intent * w.intent +
      dims.need * w.need +
      dims.budget * w.budget +
      dims.authority * w.authority +
      dims.timeline * w.timeline;
    return Math.round(Math.min(100, weighted + contactBonus));
  }

  /**
   * 分数转意图等级
   */
  private scoreToIntent(score: number): LeadEntity['intent'] {
    if (score >= 70) return 'high';
    if (score >= 50) return 'medium';
    if (score > 0) return 'low';
    return 'unknown';
  }

  /**
   * 更新线索评分、意图与分级，并落评分因子快照（Task 4.2 断点修复）
   *
   * 设计意图：
   *   - 实体注释早已声称 grade 由评分后同步更新，但此前从未真正写入（恒为默认 D），
   *     导致分配侧 grade→priority 映射失效；本方法补齐该链路，使分配决策真正消费评分。
   *   - scoreDetail 记录模型版本/各维度分值/联系方式加分/评分理由，评分因子与版本可追溯；
   *     重评分保留既有 feedback 样本（转化回流历史不被覆盖）。
   */
  private async updateLeadScore(
    lead: LeadEntity,
    score: number,
    intent: LeadEntity['intent'],
    factors: { dimensions: ScoreDimensions; contactBonus: number; reasoning: string },
  ): Promise<void> {
    lead.score = score;
    lead.intent = intent;
    lead.grade = LeadScoringService.scoreToGrade(score);
    lead.scoreDetail = {
      dimensions: factors.dimensions as unknown as Record<string, number>,
      contactBonus: factors.contactBonus,
      reasoning: factors.reasoning,
      modelVersion: LeadScoringService.MODEL_VERSION,
      scoredAt: new Date().toISOString(),
      feedback: lead.scoreDetail?.feedback,
    };
    await this.leadRepo.save(lead);
  }

  /**
   * 分数转分级（A/B/C/D），与 lead.entity.ts LeadGrade 注释口径一致
   */
  private static scoreToGrade(score: number): LeadEntity['grade'] {
    if (score >= 80) return 'A';
    if (score >= 60) return 'B';
    if (score >= 40) return 'C';
    return 'D';
  }

  /**
   * Task 4.2 第 8 跳：转化结果回流评分模型
   *
   * 设计意图：
   *   - 正向事件（order/payment/repurchase）：score 上调（封顶 100）、intent 提升为 high，
   *     体现"已转化线索来自高质量来源"的信号，反哺后续同类线索的优先级判断
   *   - 负向事件（refund/churn）：score 下调（下限 0），弱化对应信号
   *   - 无论正负均向 scoreDetail.feedback 追加训练样本记录（事件类型/金额/时间/分数变化），
   *     形成可离线分析的评分校准样本集；未评分线索（scoreDetail 为空）仅记录样本不调分，
   *     避免"无评分依据"的分数被回流事件凭空制造
   */
  async applyConversionFeedback(params: {
    leadId: string;
    eventType: 'order' | 'payment' | 'repurchase' | 'refund' | 'churn';
    amount?: number;
    occurredAt?: Date;
  }): Promise<LeadEntity | null> {
    const lead = await this.leadRepo.findOne({ where: { id: params.leadId } });
    if (!lead) {
      this.logger.warn(`转化回流忽略：线索不存在 leadId=${params.leadId}`);
      return null;
    }
    const positive =
      params.eventType === 'order' ||
      params.eventType === 'payment' ||
      params.eventType === 'repurchase';
    const delta = positive
      ? LeadScoringService.POSITIVE_FEEDBACK_DELTA
      : -LeadScoringService.NEGATIVE_FEEDBACK_DELTA;
    const scoreBefore = lead.score;
    if (lead.scoreDetail) {
      lead.score = Math.max(0, Math.min(100, lead.score + delta));
      if (positive) {
        lead.intent = 'high';
      } else if (params.eventType === 'churn') {
        lead.intent = 'low';
      }
      lead.grade = LeadScoringService.scoreToGrade(lead.score);
    }
    const feedback = [
      ...(lead.scoreDetail?.feedback ?? []),
      {
        eventType: params.eventType,
        amount: params.amount ?? 0,
        occurredAt: (params.occurredAt ?? new Date()).toISOString(),
        scoreDelta: lead.scoreDetail ? delta : 0,
        scoreBefore,
        scoreAfter: lead.score,
      },
    ];
    lead.scoreDetail = {
      dimensions: lead.scoreDetail?.dimensions ?? {},
      contactBonus: lead.scoreDetail?.contactBonus ?? 0,
      reasoning: lead.scoreDetail?.reasoning ?? '',
      modelVersion: lead.scoreDetail?.modelVersion ?? LeadScoringService.MODEL_VERSION,
      scoredAt: lead.scoreDetail?.scoredAt ?? new Date().toISOString(),
      feedback,
    };
    await this.leadRepo.save(lead);
    this.logger.log(
      `转化回流评分: lead=${lead.id}, event=${params.eventType}, score ${scoreBefore} -> ${lead.score}`,
    );
    return lead;
  }

  private async findLead(leadId: string, actor?: ScopedActor): Promise<LeadEntity> {
    // owner 口径（Wave 8 复审 H-1）：scope=OWN 时复合 userId，防止越权对他人线索评分写
    let where: FindOptionsWhere<LeadEntity> = { id: leadId };
    if (actor) {
      const scope = resolveScope(actor);
      if (!isAllScope(scope)) {
        where = { id: leadId, userId: scope.ownerId };
      }
    }
    const lead = await this.leadRepo.findOne({ where });
    if (!lead) throw new NotFoundException(`线索不存在: ${leadId}`);
    return lead;
  }

  private clamp(value: unknown): number {
    const num = typeof value === 'number' ? value : parseInt(String(value), 10);
    if (isNaN(num)) return 50;
    return Math.max(0, Math.min(100, num));
  }
}

/** 评分维度结构 */
export interface ScoreDimensions {
  intent: number;
  need: number;
  budget: number;
  authority: number;
  timeline: number;
}

/** 评分结果 */
export interface LeadScoreResult {
  leadId: string;
  totalScore: number;
  intent: LeadEntity['intent'];
  dimensions: ScoreDimensions;
  contactBonus: number;
  reasoning: string;
}
