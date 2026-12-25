import { Injectable, Logger, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, In, OrderByCondition } from 'typeorm';
import { TopicEntity } from './topic.entity';
import { LLMRouterService } from '../ai/services/llm-router.service';
import { CollectedContentEntity } from '../collection/entities/collected-content.entity';
import { CreateTopicDto, RecommendTopicsDto, UpdateTopicStatusDto, GenerateFromHotspotsDto } from './topic-planner.dto';

/**
 * 选题规划服务
 * 职责：
 * 1. 基于 AI 推荐选题（结合爆款分析与行业趋势）
 * 2. 管理选题生命周期（草稿→审批→进行中→完成→归档）
 * 3. 评估选题预期效果与创作难度
 * 4. 生成差异化策略建议
 * 支撑 12 步闭环中「选题规划」环节
 */
@Injectable()
export class TopicPlannerService {
  private readonly logger = new Logger(TopicPlannerService.name);

  constructor(
    @InjectRepository(TopicEntity)
    private readonly topicRepo: Repository<TopicEntity>,
    @InjectRepository(CollectedContentEntity)
    private readonly contentRepo: Repository<CollectedContentEntity>,
    private readonly llmRouter: LLMRouterService,
  ) { }

  /**
   * 基于 AI 推荐选题
   * 结合平台特性、行业趋势、目标受众生成选题建议
   */
  async recommend(userId: string, dto: RecommendTopicsDto): Promise<TopicEntity[]> {
    try {
      const count = dto.count ?? 5;
      const prompt = this.buildRecommendPrompt(dto, count);

      const { content } = await this.llmRouter.chat(prompt, { tier: 'pro', maxTokens: 4096 });

      const parsed = this.parseRecommendResult(content);
      const topics: TopicEntity[] = [];

      for (const item of parsed) {
        const entity = this.topicRepo.create({
          userId,
          title: item.title,
          description: item.description,
          platform: dto.platform,
          contentFormat: (item.contentFormat || 'short_video') as string,
          expectedEffect: item.expectedEffect || 0,
          difficulty: item.difficulty || 5,
          differentiation: item.differentiation || '',
          targetAudience: dto.targetAudience || item.targetAudience || '',
          keywords: item.keywords || [],
          viralAnalysisId: dto.viralAnalysisId,
          status: 'draft' as const,
          aiReason: item.aiReason || '',
          trafficLevel: (item.trafficLevel || 'medium') as 'low' | 'medium' | 'high' | 'viral',
          source: 'ai_recommend' as const,
        });
        const saved = await this.topicRepo.save(entity);
        topics.push(saved);
      }

      this.logger.log(`为用户 ${userId} 推荐了 ${topics.length} 个选题`);
      return topics;
    } catch (error) {
      this.logger.error(
        `选题推荐失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * Task 11.1: 基于采集热点生成选题建议
   *
   * 设计意图：
   *   - 接收一组采集内容 ID（hotspotIds），批量拉取对应采集记录
   *   - 调用 LLM 生成 5-10 个选题建议，每个选题包含标题/角度/平台/预期效果/参考
   *   - 持久化到 topic 表（source='ai_recommend'），支撑 Task 11.3 历史复用
   *   - 通过 In 操作符批量查询，避免 N+1
   *
   * @param userId 当前用户 ID，用于选题归属
   * @param dto 包含 hotspotIds、count、platform
   */
  async generateFromHotspots(
    userId: string,
    dto: GenerateFromHotspotsDto,
  ): Promise<TopicEntity[]> {
    try {
      const { hotspotIds, platform } = dto;
      const count = dto.count ?? 5;

      // 1. 批量拉取采集内容
      const contents = await this.contentRepo.find({
        where: { id: In(hotspotIds) },
      });
      if (contents.length === 0) {
        throw new NotFoundException('未找到对应的采集热点内容');
      }

      // 2. 构建 LLM prompt
      const prompt = this.buildHotspotPrompt(contents, count, platform);

      // 3. 调用 LLM
      const { content } = await this.llmRouter.chat(prompt, {
        tier: 'pro',
        maxTokens: 4096,
        temperature: 0.7,
      });

      // 4. 解析结果
      const parsed = this.parseHotspotResult(content);
      if (parsed.length === 0) {
        this.logger.warn('LLM 返回结果解析为空，请检查 prompt 或模型响应');
        return [];
      }

      // 5. 持久化到 topic 表，source='ai_recommend' 支撑历史复用
      const topics: TopicEntity[] = [];
      for (const item of parsed) {
        // 寻找该选题引用的主要参考内容（取第一个匹配 platform 的，否则取第一个）
        const reference = contents.find((c) => c.platform === item.platform) || contents[0];
        const entity = this.topicRepo.create({
          userId,
          title: item.title,
          description: item.angle || item.description || '',
          platform: item.platform || platform || 'douyin',
          contentFormat: 'short_video',
          expectedEffect: item.expectedEffect ?? 0,
          difficulty: 5,
          differentiation: item.angle || '',
          targetAudience: item.targetAudience || '',
          keywords: item.keywords || [],
          status: 'draft' as const,
          aiReason: item.expectedEffectDesc || '',
          trafficLevel: (item.trafficLevel || 'medium') as 'low' | 'medium' | 'high' | 'viral',
          source: 'ai_recommend' as const,
          insightMeta: {
            sourceContentId: reference?.id,
            sourceContentTitle: reference?.title || '',
            insightReason: item.reference || '',
          },
        });
        const saved = await this.topicRepo.save(entity);
        topics.push(saved);
      }

      this.logger.log(
        `基于 ${contents.length} 条热点为用户 ${userId} 生成了 ${topics.length} 个选题`,
      );
      return topics;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(
        `基于热点生成选题失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * 构建"基于热点生成选题"的 LLM prompt
   *
   * 设计意图：
   *   - 将采集内容的标题/描述/作者/平台/标签作为热点信息输入
   *   - 明确要求 LLM 输出 JSON 数组，包含标题/角度/平台/预期效果/参考等字段
   */
  private buildHotspotPrompt(
    contents: CollectedContentEntity[],
    count: number,
    platform?: string,
  ): string {
    const hotspotsContent = contents
      .map((c, idx) => {
        const tags = (c.tags || []).join('/');
        const topics = (c.topics || []).join('/');
        return `【热点${idx + 1}】平台: ${c.platform}
标题: ${c.title || '(无标题)'}
描述: ${c.description || '(无描述)'}
作者: ${c.authorName || '匿名'}
标签: ${tags || '无'}
话题: ${topics || '无'}
发布时间: ${c.publishTime ? new Date(c.publishTime).toISOString() : '未知'}`;
      })
      .join('\n\n');

    return `你是内容选题专家。基于以下热点信息，生成 ${count} 个选题建议。

热点信息：
${hotspotsContent}

${platform ? `目标平台倾向：${platform}` : '目标平台可从抖音/小红书/视频号/B站中选择'}

每个选题必须包含以下字段：
- title: 选题标题（15字以内，吸引眼球）
- angle: 角度/切入点（30字以内，说明本选题独特的切入视角）
- platform: 目标平台（douyin/xiaohongshu/wechat_channel/bilibili）
- expectedEffect: 预期效果评分 1-10 的数字（基于热点趋势预测）
- expectedEffectDesc: 预期效果描述（30字以内，说明为什么有此预期）
- reference: 参考内容（引用哪个热点的哪部分，30字以内）
- targetAudience: 目标受众描述（20字以内）
- keywords: 核心关键词数组（3-5个）
- trafficLevel: 流量等级（low/medium/high/viral）

以 JSON 数组格式返回，不要其他文字。格式示例：
[
  {
    "title": "选题标题",
    "angle": "切入点",
    "platform": "douyin",
    "expectedEffect": 8,
    "expectedEffectDesc": "预期效果说明",
    "reference": "参考热点1的标题/角度",
    "targetAudience": "25-35岁女性白领",
    "keywords": ["关键词1", "关键词2"],
    "trafficLevel": "high"
  }
]`;
  }

  /**
   * 解析"基于热点生成选题"的 LLM 响应
   *
   * 设计意图：
   *   - 兼容 ```json``` 代码块包裹的响应
   *   - 解析失败时返回空数组，不抛错（由调用方处理）
   */
  private parseHotspotResult(content: string): Array<{
    title: string;
    angle?: string;
    description?: string;
    platform?: string;
    expectedEffect?: number;
    expectedEffectDesc?: string;
    reference?: string;
    targetAudience?: string;
    keywords?: string[];
    trafficLevel?: string;
  }> {
    try {
      const jsonStr = content
        .replace(/```json\n?/g, '')
        .replace(/```\n?/g, '')
        .trim();
      const parsed = JSON.parse(jsonStr);
      if (!Array.isArray(parsed)) return [];
      return parsed;
    } catch {
      this.logger.warn('解析热点选题结果失败，返回空数组');
      return [];
    }
  }

  /**
   * 手动创建选题
   */
  async create(userId: string, dto: CreateTopicDto): Promise<TopicEntity> {
    try {
      const entity = this.topicRepo.create({
        userId,
        title: dto.title,
        description: dto.description,
        platform: dto.platform,
        contentFormat: dto.contentFormat || 'short_video',
        expectedEffect: dto.expectedEffect ?? 0,
        difficulty: dto.difficulty ?? 5,
        differentiation: dto.differentiation || '',
        targetAudience: dto.targetAudience || '',
        keywords: dto.keywords || [],
        viralAnalysisId: dto.viralAnalysisId,
        status: 'draft' as const,
        source: 'manual',
      });
      const saved = await this.topicRepo.save(entity);
      this.logger.log(`用户 ${userId} 创建选题: ${saved.id}`);
      return saved;
    } catch (error) {
      this.logger.error(`创建选题失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * Task 8.1: 基于数据洞察创建选题
   *
   * 设计意图：
   *   由 InsightsService.generateInsights 自动调用，将数据洞察转化为可执行的选题建议。
   *   与手动创建/AI 推荐区分的关键在于 source='data_insight'，
   *   并附带 insightMeta 记录洞察来源（基于哪条热门内容）。
   *
   * 幂等性：通过 insightMeta.sourceContentId 避免对同一热门内容重复生成选题
   *
   * @param userId 归属用户 ID（默认 system，表示系统自动生成）
   * @param input 洞察选题入参
   */
  async createTopicFromInsight(
    userId: string,
    input: {
      title: string;
      description: string;
      platform: string;
      contentFormat?: string;
      expectedEffect?: number;
      difficulty?: number;
      differentiation?: string;
      targetAudience?: string;
      keywords?: string[];
      trafficLevel?: 'low' | 'medium' | 'high' | 'viral';
      aiReason?: string;
      insightMeta: {
        sourceContentId: string;
        sourceContentTitle?: string;
        expectedPlays?: number;
        insightReason?: string;
      };
    },
  ): Promise<TopicEntity | null> {
    try {
      // 幂等性检查：同一热门内容不重复生成洞察选题
      // 通过 LIKE 查询 insightMeta JSON 字段中的 sourceContentId
      const existing = await this.topicRepo
        .createQueryBuilder('t')
        .where("t.source = :source", { source: 'data_insight' })
        .andWhere("t.insightMeta LIKE :keyword", {
          keyword: `%"sourceContentId":"${input.insightMeta.sourceContentId}"%`,
        })
        .getOne();
      if (existing) {
        this.logger.debug(
          `洞察选题已存在 sourceContentId=${input.insightMeta.sourceContentId}，跳过创建`,
        );
        return null;
      }

      const entity = this.topicRepo.create({
        userId,
        title: input.title,
        description: input.description,
        platform: input.platform,
        contentFormat: input.contentFormat || 'short_video',
        expectedEffect: input.expectedEffect ?? 0,
        difficulty: input.difficulty ?? 5,
        differentiation: input.differentiation || '',
        targetAudience: input.targetAudience || '',
        keywords: input.keywords || [],
        status: 'draft' as const,
        aiReason: input.aiReason || '',
        trafficLevel: input.trafficLevel || 'medium',
        source: 'data_insight',
        insightMeta: input.insightMeta,
      });
      const saved = await this.topicRepo.save(entity);
      this.logger.log(
        `数据洞察选题已创建: id=${saved.id}, sourceContentId=${input.insightMeta.sourceContentId}`,
      );
      return saved;
    } catch (error) {
      this.logger.error(
        `创建数据洞察选题失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  /**
   * Task 4.3（agent→loop）：智能体基于反馈数据生成新选题
   *
   * 设计意图：
   *   1. 来源选题的反馈快照（feedbackMeta/hotScore，由 feedback-loop.syncFeedbackToTopics 写回）
   *      已由工具层读取并提炼为衍生方向，本方法负责落库——闭环"反馈→新选题"的智能体驱动路径
   *   2. source='agent_feedback' + agentMeta 血缘标注（tool/traceId/来源选题与反馈快照），
   *      与 manual/ai_recommend/data_insight 区分，保证智能体产物可追溯、可审计
   *   3. owner 口径：仅允许读本人名下的来源选题（userId 复合条件），跨 owner 统一 404 语义（防存在性探测）
   *   4. 幂等性：同一 sourceTopicId 已生成过 agent_feedback 衍生选题则返回既有记录（防重复触发刷库）
   *
   * 信息时效：截至 2026-08-14
   */
  /**
   * Task 4.3（agent→loop）：按 owner 口径查询单个选题
   *
   * 供智能体工具（create_topic_from_feedback）读取来源选题的反馈回哺快照
   * （hotScore/feedbackMeta，由 feedback-loop.syncFeedbackToTopics 写回）。
   * owner 口径：{ id, userId } 复合条件，不存在或跨 owner 统一返回 null（调用方按 404 语义处理）。
   */
  async findOneByUser(
    userId: string,
    topicId: string,
  ): Promise<TopicEntity | null> {
    return this.topicRepo.findOne({ where: { id: topicId, userId } });
  }
  async createTopicFromAgentFeedback(
    userId: string,
    input: {
      sourceTopicId: string;
      title: string;
      description: string;
      platform: string;
      contentFormat?: string;
      keywords?: string[];
      differentiation?: string;
      targetAudience?: string;
      difficulty?: number;
      expectedEffect?: number;
      agentMeta: {
        tool: string;
        traceId?: string;
        sourceHotScore?: number;
        sourceFeedback?: Record<string, unknown>;
      };
    },
  ): Promise<TopicEntity> {
    // owner 口径：来源选题必须属于本人，不存在或跨 owner 统一 NotFoundException（404 语义）
    const source = await this.topicRepo.findOne({
      where: { id: input.sourceTopicId, userId },
    });
    if (!source) {
      throw new NotFoundException(`选题 ${input.sourceTopicId} 不存在`);
    }

    // 幂等：同一来源选题已生成过衍生选题则直接返回既有记录（与 createTopicFromInsight 同构）
    const existing = await this.topicRepo
      .createQueryBuilder('t')
      .where('t.source = :source', { source: 'agent_feedback' })
      .andWhere('t.agentMeta LIKE :keyword', {
        keyword: `%"sourceTopicId":"${input.sourceTopicId}"%`,
      })
      .getOne();
    if (existing) {
      this.logger.debug(
        `智能体反馈选题已存在 sourceTopicId=${input.sourceTopicId}，跳过重复创建`,
      );
      return existing;
    }

    try {
      const entity = this.topicRepo.create({
        userId,
        title: input.title,
        description: input.description,
        platform: input.platform,
        contentFormat: input.contentFormat || source.contentFormat || 'short_video',
        expectedEffect: input.expectedEffect ?? source.expectedEffect ?? 0,
        difficulty: input.difficulty ?? source.difficulty ?? 5,
        differentiation: input.differentiation || source.differentiation || '',
        targetAudience: input.targetAudience || source.targetAudience || '',
        keywords:
          input.keywords && input.keywords.length > 0
            ? input.keywords
            : source.keywords || [],
        status: 'draft' as const,
        source: 'agent_feedback',
        agentMeta: {
          ...input.agentMeta,
          sourceTopicId: input.sourceTopicId,
        },
      });
      const saved = await this.topicRepo.save(entity);
      this.logger.log(
        `智能体反馈选题已创建: id=${saved.id}, sourceTopicId=${input.sourceTopicId}, tool=${input.agentMeta.tool}`,
      );
      return saved;
    } catch (error) {
      this.logger.error(
        `创建智能体反馈选题失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }
  /**
   * Task 8.2: 查询数据洞察驱动的选题列表
   *
   * 仅返回 source='data_insight' 的选题，用于选题策划页"数据驱动建议"区域
   */
  async listInsightBasedTopics(
    userId?: string,
    options?: {
      platform?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<{ items: TopicEntity[]; total: number }> {
    const page = options?.page ?? 1;
    const pageSize = Math.min(options?.pageSize ?? 20, 100);

    const qb = this.topicRepo
      .createQueryBuilder('t')
      .where('t.source = :source', { source: 'data_insight' });

    if (userId) {
      qb.andWhere('t.userId = :userId', { userId });
    }
    if (options?.platform) {
      qb.andWhere('t.platform = :platform', { platform: options.platform });
    }

    qb.orderBy('t.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }

  /**
   * 查询选题列表
   *
   * Task 11.3: 新增 source 筛选，用于"历史选题"Tab 按 source 过滤展示
   */
  async list(
    userId: string,
    options?: {
      platform?: string;
      status?: string;
      keyword?: string;
      source?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<{ items: TopicEntity[]; total: number }> {
    const page = options?.page ?? 1;
    const pageSize = Math.min(options?.pageSize ?? 20, 100);

    const where: Record<string, unknown> = { userId };
    if (options?.platform) where.platform = options.platform;
    if (options?.status) where.status = options.status;
    if (options?.source) where.source = options.source;
    if (options?.keyword) {
      where.title = Like(`%${options.keyword}%`);
    }

    const [items, total] = await this.topicRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' } as OrderByCondition,
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    return { items, total };
  }

  /**
   * 查询单个选题详情
   */
  async findOne(id: string, userId?: string): Promise<TopicEntity> {
    const where: Record<string, unknown> = { id };
    if (userId) where.userId = userId;
    const topic = await this.topicRepo.findOne({ where });
    if (!topic) {
      throw new NotFoundException(`选题不存在: ${id}`);
    }
    return topic;
  }

  /**
   * 更新选题状态
   * 2026-08-23 IDOR 修复：actor 归属校验（super_admin 旁路），非 owner 一律 403。
   */
  async updateStatus(
    id: string,
    dto: UpdateTopicStatusDto,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<TopicEntity> {
    const topic = await this.findOne(id);
    this.assertOwnership(topic, actor);
    topic.status = dto.status;
    const saved = await this.topicRepo.save(topic);
    this.logger.log(`选题 ${id} 状态更新为: ${dto.status}`);
    return saved;
  }

  /**
   * 删除选题
   * 2026-08-23 IDOR 修复：actor 归属校验，非 owner 一律 403。
   */
  async remove(id: string, actor?: { id: string; roleCodes?: string[] }): Promise<void> {
    const topic = await this.findOne(id);
    this.assertOwnership(topic, actor);
    await this.topicRepo.remove(topic);
    this.logger.log(`选题已删除: ${id}`);
  }

  /**
   * 数据归属断言：TopicEntity.userId 必须等于 actor.id；
   * super_admin 角色（roleCodes 含 'super_admin'）旁路；未传 actor 视为系统内部调用。
   */
  private assertOwnership(topic: TopicEntity, actor?: { id: string; roleCodes?: string[] }): void {
    if (!actor) return;
    if (actor.roleCodes?.includes('super_admin')) return;
    if (topic.userId !== actor.id) {
      throw new ForbiddenException('无权操作他人的选题');
    }
  }

  /**
   * 构建 AI 推荐提示词
   */
  private buildRecommendPrompt(dto: RecommendTopicsDto, count: number): string {
    return `你是一个${dto.platform}平台的内容选题规划专家。请基于以下信息推荐${count}个高潜力选题。

${dto.industry ? `行业领域：${dto.industry}` : ''}
${dto.targetAudience ? `目标受众：${dto.targetAudience}` : ''}
${dto.viralAnalysisId ? `参考爆款分析ID：${dto.viralAnalysisId}` : ''}

请按以下JSON数组格式输出，每个选题包含：
[
  {
    "title": "选题标题（15字以内，吸引眼球）",
    "description": "选题详细描述（100字以内，说明切入点和价值）",
    "contentFormat": "short_video/long_video/image_text",
    "expectedEffect": 1-10的数字,
    "difficulty": 1-10的数字,
    "differentiation": "差异化策略描述",
    "targetAudience": "目标受众描述",
    "keywords": ["关键词1", "关键词2", "关键词3"],
    "aiReason": "AI推荐理由（50字以内）",
    "trafficLevel": "low/medium/high/viral"
  }
]

要求：
1. 选题要结合平台特性与当前热点趋势
2. 预期效果评分基于流量潜力与转化可能性
3. 难度评分基于创作成本与技术门槛
4. 差异化策略要明确区分于同质化内容
5. 只输出JSON数组，不要其他文字`;
  }

  /**
   * 解析 AI 推荐结果
   */
  private parseRecommendResult(content: string): Array<{
    title: string;
    description: string;
    contentFormat?: string;
    expectedEffect?: number;
    difficulty?: number;
    differentiation?: string;
    targetAudience?: string;
    keywords?: string[];
    aiReason?: string;
    trafficLevel?: string;
  }> {
    try {
      const jsonStr = content
        .replace(/```json\n?/g, '')
        .replace(/```\n?/g, '')
        .trim();
      const parsed = JSON.parse(jsonStr);
      if (!Array.isArray(parsed)) return [];
      return parsed;
    } catch {
      this.logger.warn('解析选题推荐结果失败，返回空数组');
      return [];
    }
  }
}
