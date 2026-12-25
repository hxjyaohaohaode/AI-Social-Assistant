import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type FindOptionsWhere } from 'typeorm';
import { LeadEntity } from './lead.entity';
import { LLMRouterService } from '../ai/services/llm-router.service';
import { CaptureLeadDto, AssignLeadDto, QueryLeadsDto } from './lead-engine.dto';
import { RecycleBinService } from '../../common/services/recycle-bin.service';
import { resolveScope, isAllScope } from '../../common/utils/actor-scope.util';
import type { ScopedActor } from '../../common/utils/actor-scope.util';

/**
 * owner 口径（Wave 8 复审 H-1 修复，与 Task 2.2 批量端点同源）：
 *   LeadEntity.userId 为线索归属字段；HTTP 直达的单条/列表读写必须复合
 *   resolveScope 条件（scope=OWN 时强制 userId=actor.id），否则跨用户 UUID
 *   即可越权读取 contactInfo（手机号/微信等 PII）并篡改状态/分配。
 *   actor 参数可选：内部链路（队列/智能体已自行校验归属）不传时保持原行为。
 */

@Injectable()
export class LeadEngineService {
  private readonly logger = new Logger(LeadEngineService.name);

  constructor(
    @InjectRepository(LeadEntity)
    private readonly leadRepo: Repository<LeadEntity>,
    private readonly llmRouter: LLMRouterService,
    private readonly recycleBinService: RecycleBinService,
  ) { }

  async capture(dto: CaptureLeadDto): Promise<LeadEntity> {
    try {
      // 线索去重：基于手机号/微信号/平台ID 防止重复入库
      // 设计意图：同一联系方式的线索只保留一条，已存在则返回原线索
      if (dto.contactInfo) {
        const dedupKeys = this.extractDedupKeys(dto.contactInfo);
        for (const key of dedupKeys) {
          const existing = await this.leadRepo
            .createQueryBuilder('lead')
            .where('lead.contactInfo LIKE :kw', { kw: `%${key}%` })
            .andWhere('lead.platform = :platform', { platform: dto.platform })
            .getOne();
          if (existing) {
            this.logger.log(
              `线索去重命中: 现有线索 ${existing.id} 与新线索联系方式重叠（${key}）`,
            );
            return existing;
          }
        }
      }

      const lead = this.leadRepo.create({
        source: dto.source,
        platform: dto.platform,
        contactInfo: dto.contactInfo,
        content: dto.content,
        status: 'new',
        intent: 'unknown',
        score: 0,
        grade: 'D',
      });
      const saved = await this.leadRepo.save(lead);
      this.logger.log(`线索已捕获: ${saved.id}`);
      return saved;
    } catch (error) {
      this.logger.error(`捕获线索失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 从联系方式中提取去重关键字（手机号/微信号）
   * 设计意图：
   *   - 手机号：匹配 11 位数字（1[3-9]\d{9}）
   *   - 微信号：匹配 "微信: xxx" / "wechat: xxx" / "wx: xxx" 后跟字母数字串
   *   - 邮箱：完整匹配作为去重键
   */
  private extractDedupKeys(contactInfo: string): string[] {
    const keys: string[] = [];
    const phoneMatch = contactInfo.match(/1[3-9]\d{9}/g);
    if (phoneMatch) keys.push(...phoneMatch);
    const wechatMatch = contactInfo.match(/(?:微信|wechat|wx)[:\s]*([A-Za-z0-9_-]{6,20})/i);
    if (wechatMatch && wechatMatch[1]) keys.push(wechatMatch[1]);
    const emailMatch = contactInfo.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g);
    if (emailMatch) keys.push(...emailMatch);
    return keys;
  }

  async score(leadId: string, actor?: ScopedActor): Promise<{ leadId: string; score: number; intent: string }> {
    try {
      const lead = await this.leadRepo.findOne({ where: this.ownerCriteria(leadId, actor) });
      if (!lead) {
        throw new NotFoundException(`线索不存在: ${leadId}`);
      }

      const prompt = `你是一个客户意图分析专家。请分析以下客户线索，评估其购买意图强度和评分。

来源：${lead.source}
平台：${lead.platform}
内容：${lead.content}
联系方式：${lead.contactInfo || '无'}

请按以下JSON格式输出：
{
  "score": 75,
  "intent": "high",
  "reason": "评分理由"
}

score范围0-100，intent可选：high/medium/low/unknown。只输出JSON。`;

      const { content } = await this.llmRouter.chat(prompt, { tier: 'flash' });

      const parsed = this.parseScoreResult(content);

      lead.score = parsed.score;
      lead.intent = parsed.intent;
      lead.grade = this.scoreToGrade(parsed.score);
      await this.leadRepo.save(lead);

      this.logger.log(`线索评分完成: ${leadId}, 评分: ${parsed.score}, 意图: ${parsed.intent}, 分级: ${lead.grade}`);
      return { leadId, score: parsed.score, intent: parsed.intent };
    } catch (error) {
      this.logger.error(`线索评分失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 四维度评分：意向度 / 购买力 / 紧迫性 / 匹配度
   *
   * 设计意图：
   *   - 与 scoreLead（意向度/匹配度/转化概率）互补，本方法聚焦业务核心四维
   *   - 评分后自动计算综合分与 A/B/C/D 分级
   *   - 真实调用 LLMRouterService（DeepSeek），失败降级为本地规则评分
   *
   * 维度说明：
   *   1. intent（意向度）：购买/合作意愿强度
   *   2. purchasingPower（购买力）：预算/消费能力信号
   *   3. urgency（紧迫性）：时间要求紧迫程度
   *   4. match（匹配度）：需求与产品/服务匹配度
   */
  async scoreFourDimensions(leadId: string, actor?: ScopedActor): Promise<{
    leadId: string;
    dimensions: {
      intent: number;
      purchasingPower: number;
      urgency: number;
      match: number;
    };
    totalScore: number;
    grade: LeadEntity['grade'];
    reasoning: string;
  }> {
    const lead = await this.findLeadEntity(leadId, actor);
    try {
      const prompt = this.buildFourDimScorePrompt(lead);
      const { content } = await this.llmRouter.chat(prompt, {
        tier: 'flash',
        maxTokens: 1024,
        temperature: 0.2,
      });
      const parsed = this.parseFourDimScore(content);
      const totalScore = Math.round(
        (parsed.intent + parsed.purchasingPower + parsed.urgency + parsed.match) / 4,
      );
      const grade = this.scoreToGrade(totalScore);
      lead.score = totalScore;
      lead.intent = this.scoreToIntent(totalScore);
      lead.grade = grade;
      await this.leadRepo.save(lead);
      this.logger.log(
        `四维评分完成: lead=${leadId}, 意向=${parsed.intent}, 购买力=${parsed.purchasingPower}, 紧迫=${parsed.urgency}, 匹配=${parsed.match}, 分级=${grade}`,
      );
      return { leadId, dimensions: parsed, totalScore, grade, reasoning: parsed.reasoning ?? '' };
    } catch (error) {
      this.logger.error(`四维评分失败: ${leadId}, ${(error as Error).message}`);
      const fallback = this.fallbackFourDimScore(lead);
      const grade = this.scoreToGrade(fallback.totalScore);
      lead.score = fallback.totalScore;
      lead.intent = this.scoreToIntent(fallback.totalScore);
      lead.grade = grade;
      await this.leadRepo.save(lead);
      return {
        leadId,
        dimensions: fallback.dimensions,
        totalScore: fallback.totalScore,
        grade,
        reasoning: fallback.reasoning,
      };
    }
  }

  private buildFourDimScorePrompt(lead: LeadEntity): string {
    return `你是客户线索质量评估专家。请基于以下四维度对线索评分（0-100）。

线索信息：
- 平台：${lead.platform}
- 来源：${lead.sourceType || lead.source}
- 内容：${lead.content}
- 联系方式：${lead.contactInfo || '未提供'}

评分维度：
1. intent（意向度）：线索表达的购买/合作意愿强度
2. purchasingPower（购买力）：线索中透露的预算或消费能力信号
3. urgency（紧迫性）：线索中体现的时间要求紧迫程度
4. match（匹配度）：线索需求与产品/服务的匹配度

请按以下JSON格式输出：
{
  "intent": 0-100,
  "purchasingPower": 0-100,
  "urgency": 0-100,
  "match": 0-100,
  "reasoning": "评分理由（100字以内）"
}
只输出JSON，不要其他内容。`;
  }

  private parseFourDimScore(content: string): {
    intent: number;
    purchasingPower: number;
    urgency: number;
    match: number;
    reasoning?: string;
  } {
    try {
      const jsonStr = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(jsonStr);
      return {
        intent: this.clamp(parsed.intent),
        purchasingPower: this.clamp(parsed.purchasingPower),
        urgency: this.clamp(parsed.urgency),
        match: this.clamp(parsed.match),
        reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning : undefined,
      };
    } catch {
      this.logger.warn('解析四维评分结果失败');
      return { intent: 50, purchasingPower: 50, urgency: 50, match: 50, reasoning: '解析失败' };
    }
  }

  private fallbackFourDimScore(lead: LeadEntity): {
    dimensions: { intent: number; purchasingPower: number; urgency: number; match: number };
    totalScore: number;
    reasoning: string;
  } {
    let intent = 40;
    if (lead.contactInfo) intent += 15;
    if (lead.content.length > 50) intent += 10;
    const dimensions = {
      intent: Math.min(100, intent),
      purchasingPower: 50,
      urgency: 45,
      match: 55,
    };
    const totalScore = Math.round(
      (dimensions.intent + dimensions.purchasingPower + dimensions.urgency + dimensions.match) / 4,
    );
    return { dimensions, totalScore, reasoning: 'LLM 调用失败，使用本地规则评分' };
  }

  /**
   * 评分转分级（A/B/C/D）
   * - A: 80-100（高价值，优先跟进）
   * - B: 60-79（中高价值，常规跟进）
   * - C: 40-59（中低价值，保持观察）
   * - D: 0-39（低价值，暂不跟进）
   */
  private scoreToGrade(score: number): LeadEntity['grade'] {
    if (score >= 80) return 'A';
    if (score >= 60) return 'B';
    if (score >= 40) return 'C';
    return 'D';
  }

  /**
   * Task 19.2: AI 线索评分（多维：意向度/匹配度/转化概率）。
   *
   * 设计意图：
   *   - 与现有 score() 方法的单维评分互补，本方法返回三个独立维度的评分。
   *   - 复用 LLMRouterService 调用 LLM，使用 flash 策略控制成本。
   *   - 详细 BANT 评分（预算/权限/需求/时机）由 LeadScoringService.scoreLead 提供，
   *     本方法聚焦"意向度/匹配度/转化概率"三维度，与 LeadScoringService 互补不冲突。
   *   - 失败时降级为本地规则评分，不阻塞业务流程。
   *
   * 性能优化（2026-07-20）：
   *   - 新增可选 leadEntity 参数，避免在 batchScoreLeads 循环中重复查询同一记录
   *   - 当外部已持有 LeadEntity 实例时直接复用，节省一次数据库往返
   *
   * @param leadId 线索 ID
   * @param leadEntity 可选的 LeadEntity 实例，未传入时从数据库查询
   */
  async scoreLead(leadId: string, leadEntity?: LeadEntity, actor?: ScopedActor): Promise<{
    leadId: string;
    intentScore: number;
    matchScore: number;
    conversionProbability: number;
    reasoning: string;
  }> {
    const lead = leadEntity ?? await this.findLeadEntity(leadId, actor);
    try {
      const prompt = this.buildMultiDimScorePrompt(lead);
      const { content } = await this.llmRouter.chat(prompt, {
        tier: 'flash',
        maxTokens: 1024,
        temperature: 0.2,
      });
      const parsed = this.parseMultiDimScore(content);
      // 持久化综合分（三维度平均）到 lead.score
      const overall = Math.round(
        (parsed.intentScore + parsed.matchScore + parsed.conversionProbability) / 3,
      );
      lead.score = overall;
      lead.intent = this.scoreToIntent(overall);
      lead.grade = this.scoreToGrade(overall);
      await this.leadRepo.save(lead);
      this.logger.log(
        `多维评分完成: lead=${leadId}, 意向=${parsed.intentScore}, 匹配=${parsed.matchScore}, 转化=${parsed.conversionProbability}, 分级=${lead.grade}`,
      );
      return { leadId, ...parsed };
    } catch (error) {
      this.logger.error(`AI 多维评分失败: ${leadId}, ${(error as Error).message}`);
      // 降级：返回本地规则评分
      const fallback = this.fallbackScore(lead);
      return { leadId, ...fallback };
    }
  }

  /**
   * Task 19.2: 批量评分入口（与 LeadScoringService.batchScore 互补）。
   * 设计意图：本方法直接调用 scoreLead，与多维评分逻辑保持一致。
   *
   * 性能优化（2026-07-20）：
   *   - 复用 getMany() 返回的 LeadEntity 实例直接传入 scoreLead，
   *     避免 N+1 查询（原实现每次循环内 scoreLead 都会 findOne 同一条记录）
   *   - 批量评分 N 条线索，查询次数从 2N 降为 N+1（仅持久化 save 时各 1 次）
   */
  async batchScoreLeads(options?: {
    platform?: string;
    sourceType?: string;
    limit?: number;
  }): Promise<{ total: number; scored: number; failed: number }> {
    const limit = Math.min(options?.limit ?? 50, 200);
    const qb = this.leadRepo
      .createQueryBuilder('lead')
      .where('lead.score = 0')
      .orderBy('lead.createdAt', 'DESC')
      .take(limit);
    if (options?.platform) qb.andWhere('lead.platform = :platform', { platform: options.platform });
    if (options?.sourceType) qb.andWhere('lead.sourceType = :sourceType', { sourceType: options.sourceType });

    const leads = await qb.getMany();
    let scored = 0;
    let failed = 0;
    for (const lead of leads) {
      try {
        // N+1 修复：直接传递 lead 实体，避免 scoreLead 内部再次查询数据库
        await this.scoreLead(lead.id, lead);
        scored++;
      } catch {
        failed++;
      }
    }
    this.logger.log(`批量多维评分完成: 评分=${scored}, 失败=${failed}`);
    return { total: leads.length, scored, failed };
  }

  private buildMultiDimScorePrompt(lead: LeadEntity): string {
    return `你是客户线索质量评估专家。请基于以下三维度对线索评分（0-100）。

线索信息：
- 平台：${lead.platform}
- 来源：${lead.sourceType || lead.source}
- 内容：${lead.content}
- 联系方式：${lead.contactInfo || '未提供'}

评分维度：
1. intentScore（意向度）：线索表达的购买/合作意愿强度
2. matchScore（匹配度）：线索需求与产品/服务的匹配度
3. conversionProbability（转化概率）：综合判断该线索最终转化的概率

请按以下JSON格式输出：
{
  "intentScore": 0-100,
  "matchScore": 0-100,
  "conversionProbability": 0-100,
  "reasoning": "评分理由（100字以内）"
}
只输出JSON，不要其他内容。`;
  }

  private parseMultiDimScore(content: string): {
    intentScore: number;
    matchScore: number;
    conversionProbability: number;
    reasoning: string;
  } {
    try {
      const jsonStr = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(jsonStr);
      return {
        intentScore: this.clamp(parsed.intentScore),
        matchScore: this.clamp(parsed.matchScore),
        conversionProbability: this.clamp(parsed.conversionProbability),
        reasoning: parsed.reasoning || '',
      };
    } catch {
      this.logger.warn('解析多维评分结果失败');
      return { intentScore: 50, matchScore: 50, conversionProbability: 30, reasoning: '解析失败' };
    }
  }

  private fallbackScore(lead: LeadEntity): {
    intentScore: number;
    matchScore: number;
    conversionProbability: number;
    reasoning: string;
  } {
    // 简单规则：有联系方式 +20，内容长度 > 50 +10
    let intent = 40;
    if (lead.contactInfo) intent += 20;
    if (lead.content.length > 50) intent += 10;
    return {
      intentScore: Math.min(100, intent),
      matchScore: 50,
      conversionProbability: Math.min(100, intent - 10),
      reasoning: 'LLM 调用失败，使用本地规则评分',
    };
  }

  private scoreToIntent(score: number): LeadEntity['intent'] {
    if (score >= 70) return 'high';
    if (score >= 50) return 'medium';
    if (score > 0) return 'low';
    return 'unknown';
  }

  private clamp(value: unknown): number {
    const num = typeof value === 'number' ? value : parseInt(String(value), 10);
    if (isNaN(num)) return 50;
    return Math.max(0, Math.min(100, num));
  }

  private async findLeadEntity(id: string, actor?: ScopedActor): Promise<LeadEntity> {
    const lead = await this.leadRepo.findOne({ where: this.ownerCriteria(id, actor) });
    if (!lead) throw new NotFoundException(`线索不存在: ${id}`);
    return lead;
  }

  /** owner 复合条件（scope=OWN 时强制 userId；无 actor 为内部链路保持原行为） */
  private ownerCriteria(id: string, actor?: ScopedActor): FindOptionsWhere<LeadEntity> {
    if (!actor) return { id };
    const scope = resolveScope(actor);
    return isAllScope(scope) ? { id } : { id, userId: scope.ownerId };
  }

  async assign(dto: AssignLeadDto, actor?: ScopedActor): Promise<LeadEntity> {
    try {
      const lead = await this.leadRepo.findOne({ where: this.ownerCriteria(dto.leadId, actor) });
      if (!lead) {
        throw new NotFoundException(`线索不存在: ${dto.leadId}`);
      }

      lead.assignedTo = dto.assignedTo;
      // 状态机保护：仅当线索处于 new 状态时才推进到 contacted，
      // 避免 qualified/converted 等后续状态被 assign 操作意外回退
      if (lead.status === 'new') {
        lead.status = 'contacted';
      }
      const saved = await this.leadRepo.save(lead);

      this.logger.log(`线索已分配: ${dto.leadId} -> ${dto.assignedTo}`);
      return saved;
    } catch (error) {
      this.logger.error(`线索分配失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async findAll(query: QueryLeadsDto, actor?: ScopedActor): Promise<{ items: LeadEntity[]; total: number }> {
    try {
      const qb = this.leadRepo.createQueryBuilder('l');

      // owner 口径：scope=OWN 时列表仅返回本人线索（与批量导出同源）
      if (actor) {
        const scope = resolveScope(actor);
        if (!isAllScope(scope)) {
          qb.andWhere('l.userId = :ownerUserId', { ownerUserId: scope.ownerId });
        }
      }

      if (query.status) {
        qb.andWhere('l.status = :status', { status: query.status });
      }
      if (query.intent) {
        qb.andWhere('l.intent = :intent', { intent: query.intent });
      }
      if (query.platform) {
        qb.andWhere('l.platform = :platform', { platform: query.platform });
      }
      if (query.scoreMin !== undefined) {
        qb.andWhere('l.score >= :scoreMin', { scoreMin: query.scoreMin });
      }
      if (query.scoreMax !== undefined) {
        qb.andWhere('l.score <= :scoreMax', { scoreMax: query.scoreMax });
      }

      qb.orderBy('l.createdAt', 'DESC');

      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 20;
      qb.skip((page - 1) * pageSize).take(pageSize);

      const [items, total] = await qb.getManyAndCount();
      return { items, total };
    } catch (error) {
      this.logger.error(`查询线索列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 统计用户未读线索数量
   * "未读"定义为分配给当前用户且状态为 new（尚未联系处理）的线索
   * 供侧边栏徽章使用，查询失败返回 0
   */
  async getUnreadCount(userId: string): Promise<number> {
    try {
      return this.leadRepo.count({
        where: { assignedTo: userId, status: 'new' },
      });
    } catch (error) {
      this.logger.error(`查询未读线索数量失败: ${(error as Error).message}`, (error as Error).stack);
      return 0;
    }
  }

  async findById(id: string, actor?: ScopedActor): Promise<LeadEntity & { interactions: unknown[] }> {
    const lead = await this.leadRepo.findOne({ where: this.ownerCriteria(id, actor) });
    if (!lead) throw new NotFoundException(`线索 ${id} 不存在`);
    // 字段对齐：前端 LeadDetail 期望 interactions 字段（互动记录数组）
    // 后端目前无独立 LeadInteraction 实体，返回空数组以避免前端 undefined 导致 Table dataSource 报错
    // TODO: 后续若实现互动记录实体，此处改为关联查询
    return { ...lead, interactions: [] };
  }

  async updateStatus(id: string, status: string, actor?: ScopedActor): Promise<LeadEntity> {
    const lead = await this.leadRepo.findOne({ where: this.ownerCriteria(id, actor) });
    if (!lead) throw new NotFoundException(`线索 ${id} 不存在`);
    const validStatuses = ['new', 'contacted', 'qualified', 'converted', 'lost'];
    if (!validStatuses.includes(status)) {
      throw new BadRequestException(`无效状态: ${status}, 有效值: ${validStatuses.join(',')}`);
    }
    lead.status = status as LeadEntity['status'];
    await this.leadRepo.save(lead);
    return lead;
  }

  /**
   * 软删除线索（放入回收站）
   *
   * 设计意图：
   *   1. 不再物理删除，改为通过 RecycleBinService.softDelete 写入回收站
   *   2. 同时将 lead 的 status 标记为 'lost'，避免列表查询返回
   *   3. 返回 retentionDays，供前端提示用户"X 天内可恢复"
   */
  async remove(id: string, userId: string): Promise<{ success: boolean; retentionDays: number; recycleId: string }> {
    try {
      const lead = await this.leadRepo.findOne({ where: { id } });
      if (!lead) {
        throw new NotFoundException(`线索 ${id} 不存在`);
      }

      // 软删除：标记 status=lost（业务层软删除标记，避免列表查询返回）
      lead.status = 'lost' as LeadEntity['status'];
      await this.leadRepo.save(lead);

      // 写入回收站（含完整快照，支持恢复）
      const result = await this.recycleBinService.softDelete(
        'lead',
        id,
        lead as unknown as Record<string, unknown>,
        userId,
      );

      this.logger.log(`线索已软删除: id=${id}, recycleId=${result.recycleId}, by=${userId}`);
      return { success: true, retentionDays: result.retentionDays, recycleId: result.recycleId };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除线索失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  private parseScoreResult(content: string): { score: number; intent: 'high' | 'medium' | 'low' | 'unknown' } {
    try {
      const jsonStr = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(jsonStr);
      return {
        score: Math.max(0, Math.min(100, Number(parsed.score) || 0)),
        intent: ['high', 'medium', 'low', 'unknown'].includes(parsed.intent)
          ? parsed.intent
          : 'unknown',
      };
    } catch {
      this.logger.warn('解析线索评分结果失败，使用默认值');
      return { score: 0, intent: 'unknown' };
    }
  }
}
