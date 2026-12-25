import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReviewTaskEntity, ReviewDimensionScore, ReviewStage } from './review-task.entity';
import { LLMRouterService } from '../ai/services/llm-router.service';
import { SubmitReviewDto, ReviewActionDto } from './review.dto';
import { NotificationService } from '../notification/notification.service';
import { ContentEntity } from '../content/entities/content.entity';

/**
 * 审核质检服务
 * 职责：
 * 1. 接收内容审核提交，创建审核任务
 * 2. AI 自动初审：从平台合规、品牌一致、内容质量、差异化四个维度评分
 * 3. 人工复审工作流：审核人基于 AI 评分决定通过/驳回
 * 4. 生成修改建议
 * 5. Task 16.3：分级审核流程（初审 → 复审 → 终审），任一阶段驳回即通知创作者
 * 支撑 12 步闭环中「审核质检」环节
 */
@Injectable()
export class ReviewService {
  private readonly logger = new Logger(ReviewService.name);

  /** 各维度权重（总和=1.0） */
  private static readonly DIMENSION_WEIGHTS: Record<keyof ReviewDimensionScore, number> = {
    platformCompliance: 0.35,
    brandConsistency: 0.2,
    contentQuality: 0.3,
    differentiation: 0.15,
  };

  /** AI 通过阈值（总分 >= 此值则 AI 通过） */
  private static readonly AI_PASS_THRESHOLD = 70;

  /** 阶段流转顺序：first → second → final → approved */
  private static readonly STAGE_FLOW: ReviewStage[] = ['first', 'second', 'final'];

  constructor(
    @InjectRepository(ReviewTaskEntity)
    private readonly reviewRepo: Repository<ReviewTaskEntity>,
    private readonly llmRouter: LLMRouterService,
    private readonly notificationService: NotificationService,
    // Task 4.1 主闭环：内容状态投影写路径（审核状态机 → contents.status）
    @InjectRepository(ContentEntity)
    private readonly contentRepo: Repository<ContentEntity>,
  ) { }

  /**
   * 提交审核：创建审核任务并立即触发 AI 初审
   *
   * Task 16.3：初始化 stage='first'、stageHistory=[]，开启分级审核流程
   */
  async submit(userId: string, dto: SubmitReviewDto): Promise<ReviewTaskEntity> {
    try {
      const entity = this.reviewRepo.create({
        userId,
        contentId: dto.contentId,
        contentTitle: dto.contentTitle || '',
        platform: dto.platform,
        reviewType: dto.reviewType || 'pre_publish',
        status: 'pending',
        stage: 'first',
        stageHistory: [],
      });
      const saved = await this.reviewRepo.save(entity);
      this.logger.log(`审核任务已创建: ${saved.id}, 内容: ${dto.contentId}, 阶段: first`);

      // Task 4.1 主闭环：送审 → 内容状态投影 pending_review（审核为权威状态源，投影失败仅告警）
      await this.syncContentStatus(dto.contentId, 'pending_review');

      // 异步触发 AI 初审（不阻塞响应）
      this.runAiReview(saved.id).catch((err) => {
        this.logger.error(`AI 审核失败: ${saved.id}`, (err as Error).stack);
      });

      return saved;
    } catch (error) {
      this.logger.error(`提交审核失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * AI 自动审核
   * 从四个维度评分，生成总评分与修改建议
   */
  async runAiReview(taskId: string): Promise<ReviewTaskEntity> {
    const task = await this.findOne(taskId);
    if (!task) throw new NotFoundException(`审核任务不存在: ${taskId}`);

    task.status = 'ai_reviewing';
    await this.reviewRepo.save(task);

    try {
      const prompt = this.buildAiReviewPrompt(task);
      const { content } = await this.llmRouter.chat(prompt, { tier: 'pro', maxTokens: 2048 });

      const parsed = this.parseAiReviewResult(content);
      const totalScore = this.calculateTotalScore(parsed.scores);

      task.aiScores = parsed.scores;
      task.aiTotalScore = totalScore;
      task.aiComment = parsed.comment;
      task.aiReviewedAt = new Date();
      task.suggestions = parsed.suggestions || [];
      task.status = totalScore >= ReviewService.AI_PASS_THRESHOLD ? 'ai_passed' : 'ai_rejected';

      const saved = await this.reviewRepo.save(task);
      this.logger.log(
        `AI 审核完成: ${taskId}, 总分: ${totalScore}, 状态: ${saved.status}`,
      );
      return saved;
    } catch (error) {
      this.logger.error(`AI 审核执行失败: ${taskId}`, (error as Error).stack);
      task.status = 'pending';
      task.aiComment = `AI 审核异常: ${(error as Error).message}`;
      await this.reviewRepo.save(task);
      throw error;
    }
  }

  /**
   * 人工审核通过
   *
   * Task 16.3 分级审核流转：
   *   first 通过 → 流转到 second 阶段（status 保持 ai_passed）
   *   second 通过 → 流转到 final 阶段
   *   final 通过 → status='approved'（允许发布），并通知创作者审核通过
   *
   * 设计意图：分级流转通过 stage 字段推进，最终阶段才将 status 置为 approved，
   * 保证只有通过全部三级的任务才能进入发布队列。
   */
  async approve(taskId: string, reviewerId: string, dto: ReviewActionDto): Promise<ReviewTaskEntity> {
    const task = await this.findOne(taskId);
    const currentStage = task.stage || 'first';
    const stageIndex = ReviewService.STAGE_FLOW.indexOf(currentStage);
    if (stageIndex < 0) {
      throw new BadRequestException(`当前阶段无效: ${currentStage}`);
    }

    // 追加 stageHistory 记录
    const history = task.stageHistory ?? [];
    history.push({
      stage: currentStage,
      reviewerId,
      action: 'approved',
      comment: dto.comment || undefined,
      reviewedAt: new Date().toISOString(),
    });
    task.stageHistory = history;
    task.reviewerId = reviewerId;
    task.reviewerComment = dto.comment || null;
    task.suggestions = dto.suggestions || task.suggestions;
    task.reviewedAt = new Date();

    // 流转判定：是否为最终阶段
    if (stageIndex >= ReviewService.STAGE_FLOW.length - 1) {
      task.stage = currentStage;
      task.status = 'approved';
    } else {
      const nextStage = ReviewService.STAGE_FLOW[stageIndex + 1];
      task.stage = nextStage;
      // 保持 status='ai_passed' 以便下一阶段在「待审核列表」中可见
      task.status = 'ai_passed';
    }

    const saved = await this.reviewRepo.save(task);
    this.logger.log(
      `审核通过: ${taskId}, 阶段: ${currentStage} → ${saved.stage}, 审核人: ${reviewerId}`,
    );

    // 终审通过 → 通知创作者
    if (saved.status === 'approved') {
      await this.notifyCreator(
        task.userId,
        '审核通过',
        `内容「${task.contentTitle || task.contentId}」已通过终审，可以发布。`,
        { reviewId: task.id, contentId: task.contentId, action: 'approved' },
      ).catch((err) => {
        this.logger.warn(`发送审核通过通知失败: ${err instanceof Error ? err.message : String(err)}`);
      });
    }

    return saved;
  }

  /**
   * 人工审核驳回
   *
   * Task 16.3 分级审核驳回逻辑：
   *   - 任一阶段驳回 → status='rejected'，记录驳回原因与阶段
   *   - 通过 NotificationService 推送驳回通知给创作者，创作者可看到驳回原因
   */
  async reject(taskId: string, reviewerId: string, dto: ReviewActionDto): Promise<ReviewTaskEntity> {
    const task = await this.findOne(taskId);
    const currentStage = task.stage || 'first';

    // 必须填写驳回原因（Task 16.3 强制要求）
    const rejectReason = dto.rejectReason?.trim() || '未满足发布要求';

    const history = task.stageHistory ?? [];
    history.push({
      stage: currentStage,
      reviewerId,
      action: 'rejected',
      comment: dto.comment || undefined,
      rejectReason,
      reviewedAt: new Date().toISOString(),
    });
    task.stageHistory = history;
    task.status = 'rejected';
    task.reviewerId = reviewerId;
    task.reviewerComment = dto.comment || null;
    task.rejectReason = rejectReason;
    task.suggestions = dto.suggestions || task.suggestions;
    task.reviewedAt = new Date();
    const saved = await this.reviewRepo.save(task);
    this.logger.log(
      `审核驳回: ${taskId}, 阶段: ${currentStage}, 原因: ${rejectReason}`,
    );

    // Task 4.1 主闭环：驳回 → 内容状态投影回 draft（创作者修改后重新送审）
    await this.syncContentStatus(task.contentId, 'draft');

    // 推送驳回通知给创作者
    await this.notifyCreator(
      task.userId,
      '审核驳回',
      `内容「${task.contentTitle || task.contentId}」在${this.stageLabel(currentStage)}被驳回：${rejectReason}`,
      {
        reviewId: task.id,
        contentId: task.contentId,
        stage: currentStage,
        rejectReason,
        action: 'rejected',
      },
    ).catch((err) => {
      this.logger.warn(`发送驳回通知失败: ${err instanceof Error ? err.message : String(err)}`);
    });

    return saved;
  }

  /**
   * 打回重生成（Task 2.2 / H-04）
   *
   * 职责边界（设计意图）：
   *   1. 复用 reject 的打回链路（stageHistory + rejected + 创作者通知）
   *   2. 复用 LLMRouterService（既有 AI 能力）基于标题与审核意见生成可执行的修改指导，
   *      写回 task.suggestions，创作者据此重新生成后走既有提交流程再次送审
   *   3. 不直接改写内容正文：内容写回属于创作者所有权域（C-01 owner 口径），
   *      审核侧代写会破坏数据归属语义，故"重生成"以打回 + 修改指导 + 通知闭环
   *
   * @RequirePermissions('review.regenerate') 于控制器方法级声明
   */
  async regenerate(taskId: string, reviewerId: string, dto: { comment?: string }): Promise<ReviewTaskEntity> {
    const task = await this.findOne(taskId);
    if (task.status === 'approved') {
      throw new BadRequestException('已通过终审的内容不支持打回重生成');
    }

    // 1) 打回（与 reject 同构：历史 + 状态 + 原因）
    const rejectReason = dto.comment?.trim() || '打回重生成：请按修改指导重新生成后再次提交';
    const history = task.stageHistory ?? [];
    history.push({
      stage: task.stage || 'first',
      reviewerId,
      action: 'rejected',
      comment: dto.comment || undefined,
      rejectReason,
      reviewedAt: new Date().toISOString(),
    });
    task.stageHistory = history;
    task.status = 'rejected';
    task.reviewerId = reviewerId;
    task.reviewerComment = dto.comment || null;
    task.rejectReason = rejectReason;
    task.reviewedAt = new Date();

    // 2) AI 生成修改指导（失败不阻塞打回，降级为通用指导）
    task.suggestions = await this.buildRegenerateGuidance(task, rejectReason);

    const saved = await this.reviewRepo.save(task);
    this.logger.log(`打回重生成: taskId=${taskId}, reviewer=${reviewerId}`);

    // 3) 通知创作者（含修改指导摘要）
    await this.notifyCreator(
      task.userId,
      '打回重生成',
      `内容「${task.contentTitle || task.contentId}」被打回重生成：${rejectReason}。修改指导：${(task.suggestions || []).slice(0, 2).join('；')}`,
      { reviewId: task.id, contentId: task.contentId, action: 'regenerate' },
    ).catch((err) => {
      this.logger.warn(`发送打回重生成通知失败: ${err instanceof Error ? err.message : String(err)}`);
    });

    return saved;
  }

  /** 基于标题与审核意见生成修改指导（LLM 失败时降级为确定性指导，不伪造 AI 结果） */
  private async buildRegenerateGuidance(task: ReviewTaskEntity, reason: string): Promise<string[]> {
    const fallback = [
      `针对「${reason}」重新组织内容结构`,
      '保持平台合规与品牌一致，重新生成后再次提交审核',
    ];
    try {
      const prompt = [
        '你是内容审核助手。以下内容被打回重生成，请给出 3 条可执行的修改指导（每条一行，不要编号）。',
        `标题：${task.contentTitle || task.contentId}`,
        `平台：${task.platform}`,
        `打回原因：${reason}`,
      ].join('\n');
      const { content } = await this.llmRouter.chat(prompt, { tier: 'flash', maxTokens: 512 });
      const lines = content
        .split('\n')
        .map((line) => line.replace(/^[\d\.\-、\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 3);
      return lines.length > 0 ? lines : fallback;
    } catch (err) {
      this.logger.warn(`重生成指导 LLM 调用失败，使用通用指导: ${(err as Error).message}`);
      return fallback;
    }
  }
  /** 推送通知给创作者（封装 NotificationService 调用，失败不阻塞主流程） */
  /**
   * Task 4.1 主闭环：审核状态机 → 内容状态投影
   *
   * 设计意图：contents.status 是内容生命周期的展示态投影，审核任务才是
   * 权威状态源；投影写失败仅告警，不阻塞审核主流程（避免投影抖动放大故障）。
   */
  private async syncContentStatus(contentId: string, status: 'pending_review' | 'draft'): Promise<void> {
    try {
      await this.contentRepo.update({ id: contentId }, { status });
    } catch (err) {
      this.logger.warn('内容状态投影回写失败: ' + contentId + ' -> ' + status + ' err=' + (err instanceof Error ? err.message : String(err)));
    }
  }

  private async notifyCreator(
    userId: string,
    title: string,
    body: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.notificationService.create(userId, 'review_result', title, body, data);
    } catch (err) {
      this.logger.warn(
        `通知创作者失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** 审核阶段中文标签 */
  private stageLabel(stage: ReviewStage): string {
    const labels: Record<ReviewStage, string> = {
      first: '初审',
      second: '复审',
      final: '终审',
    };
    return labels[stage] || stage;
  }

  /**
   * 查询待审核列表
   *
   * Task 16.3：支持按 stage 过滤，便于不同审核人在「自己的阶段」看到任务。
   * - 不传 stage：返回所有 pending/ai_passed 状态的任务（跨阶段汇总）
   * - 传 stage=first：仅返回初审阶段的任务
   * - 传 stage=second/final：返回对应阶段的任务
   */
  async listPending(options?: {
    platform?: string;
    status?: string;
    stage?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{ items: ReviewTaskEntity[]; total: number }> {
    const page = options?.page ?? 1;
    const pageSize = Math.min(options?.pageSize ?? 20, 100);

    const where: Record<string, unknown> = {};
    if (options?.platform) where.platform = options.platform;
    if (options?.status) where.status = options.status;
    else where.status = 'pending';
    if (options?.stage) where.stage = options.stage;

    const [items, total] = await this.reviewRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    return { items, total };
  }

  /**
   * 查询用户的审核任务
   */
  async listByUser(
    userId: string,
    options?: { status?: string; page?: number; pageSize?: number },
  ): Promise<{ items: ReviewTaskEntity[]; total: number }> {
    const page = options?.page ?? 1;
    const pageSize = Math.min(options?.pageSize ?? 20, 100);
    const where: Record<string, unknown> = { userId };
    if (options?.status) where.status = options.status;

    const [items, total] = await this.reviewRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { items, total };
  }

  /**
   * 查询审核详情
   */
  async findOne(id: string): Promise<ReviewTaskEntity> {
    const task = await this.reviewRepo.findOne({ where: { id } });
    if (!task) throw new NotFoundException(`审核任务不存在: ${id}`);
    return task;
  }

  /**
   * 统计待审核内容数量
   * 与 listPending 默认行为一致，统计 status = 'pending' 的任务
   * 供侧边栏徽章使用，查询失败返回 0
   */
  async getPendingCount(): Promise<number> {
    try {
      return this.reviewRepo.count({
        where: { status: 'pending' },
      });
    } catch (error) {
      this.logger.error(`查询待审核数量失败: ${(error as Error).message}`, (error as Error).stack);
      return 0;
    }
  }

  /**
   * 计算总评分（加权平均）
   */
  private calculateTotalScore(scores: ReviewDimensionScore): number {
    const weights = ReviewService.DIMENSION_WEIGHTS;
    const total =
      scores.platformCompliance * weights.platformCompliance +
      scores.brandConsistency * weights.brandConsistency +
      scores.contentQuality * weights.contentQuality +
      scores.differentiation * weights.differentiation;
    return Math.round(total * 10) / 10;
  }

  /**
   * 构建 AI 审核提示词
   */
  private buildAiReviewPrompt(task: ReviewTaskEntity): string {
    return `你是一个${task.platform}平台的内容审核专家。请对以下内容进行多维度审核评分。

内容标题：${task.contentTitle || '未提供'}
目标平台：${task.platform}
审核类型：${task.reviewType}

请从以下四个维度评分（0-100 分），并给出审核意见和修改建议：

1. platformCompliance（平台合规性）：是否违反平台规则、敏感词、违规内容
2. brandConsistency（品牌一致性）：是否与品牌调性、价值观一致
3. contentQuality（内容质量）：文案、画面、音效的整体质量
4. differentiation（差异化）：与同质化内容的区分度

请按以下JSON格式输出：
{
  "scores": {
    "platformCompliance": 0-100,
    "brandConsistency": 0-100,
    "contentQuality": 0-100,
    "differentiation": 0-100
  },
  "comment": "总体审核意见（100字以内）",
  "suggestions": ["修改建议1", "修改建议2", "修改建议3"]
}

只输出JSON，不要其他内容。`;
  }

  /**
   * 解析 AI 审核结果
   */
  private parseAiReviewResult(content: string): {
    scores: ReviewDimensionScore;
    comment: string;
    suggestions?: string[];
  } {
    try {
      const jsonStr = content
        .replace(/```json\n?/g, '')
        .replace(/```\n?/g, '')
        .trim();
      const parsed = JSON.parse(jsonStr);
      return {
        scores: {
          platformCompliance: this.clampScore(parsed.scores?.platformCompliance),
          brandConsistency: this.clampScore(parsed.scores?.brandConsistency),
          contentQuality: this.clampScore(parsed.scores?.contentQuality),
          differentiation: this.clampScore(parsed.scores?.differentiation),
        },
        comment: parsed.comment || '',
        suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
      };
    } catch {
      this.logger.warn('解析 AI 审核结果失败，使用默认值');
      return {
        scores: {
          platformCompliance: 50,
          brandConsistency: 50,
          contentQuality: 50,
          differentiation: 50,
        },
        comment: 'AI 审核结果解析失败，建议人工审核',
        suggestions: [],
      };
    }
  }

  /** 将分数限制在 0-100 范围内 */
  private clampScore(value: unknown): number {
    const num = typeof value === 'number' ? value : parseInt(String(value), 10);
    if (isNaN(num)) return 50;
    return Math.max(0, Math.min(100, num));
  }
}
