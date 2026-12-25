import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ViralAnalysisEntity } from '../entities/viral-analysis.entity';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { AnalyzeViralDto, GenerateVariantsDto } from '../dto/viral-replicator.dto';

/**
 * 爆款分析服务
 *
 * 设计意图：
 *   原属 viral-replicator 模块（ViralReplicatorService），合并到 topic-planner 后重命名为 ViralAnalyzerService，
 *   作为"选题参考工具"提供爆款内容分析能力。分析结果可被 TopicPlannerService 引用生成选题建议。
 *
 * 职责：
 *   1. analyze: 拉取竞品内容，调用 LLM 拆解爆款结构（钩子/痛点/解决方案/CTA）与风格
 *   2. generateVariants: 基于分析结果，让 LLM 生成保持结构但替换内容的变体
 *   3. findOne: 查询分析详情（供前端展示分析报告、关联选题等）
 */
@Injectable()
export class ViralAnalyzerService {
  private readonly logger = new Logger(ViralAnalyzerService.name);

  constructor(
    @InjectRepository(ViralAnalysisEntity)
    private readonly analysisRepo: Repository<ViralAnalysisEntity>,
    private readonly llmRouter: LLMRouterService,
  ) {}

  /**
   * 分析爆款内容结构
   *
   * 设计意图：
   *   - 构建 prompt 让 LLM 按 JSON 格式输出爆款的 structure/style/hashtags
   *   - 解析失败时使用默认值，保证不抛错（由调用方处理空结果）
   *   - 持久化到 viral_analyses 表，状态置为 'analyzed'
   */
  async analyze(userId: string, dto: AnalyzeViralDto): Promise<ViralAnalysisEntity> {
    try {
      const prompt = `你是一个爆款内容分析专家。请分析以下${dto.platform}平台的内容，提取其爆款结构。

内容链接：${dto.sourceUrl}

请按以下JSON格式输出分析结果：
{
  "structure": {
    "hook": "开头3秒的钩子策略",
    "painPoint": "击中的用户痛点",
    "solution": "提供的解决方案",
    "cta": "行动号召方式"
  },
  "style": {
    "visualStyle": "视觉风格描述",
    "tone": "语气风格",
    "pace": "节奏特点"
  },
  "hashtags": ["标签1", "标签2", "标签3"]
}

只输出JSON，不要其他内容。`;

      const { content } = await this.llmRouter.chat(prompt, { tier: 'pro' });

      const parsed = this.parseAnalysisResult(content);

      const entity = this.analysisRepo.create({
        userId,
        sourceUrl: dto.sourceUrl,
        platform: dto.platform,
        structure: parsed.structure,
        style: parsed.style,
        hashtags: parsed.hashtags,
        status: 'analyzed',
      });

      const saved = await this.analysisRepo.save(entity);
      this.logger.log(`爆款分析完成: ${saved.id}`);
      return saved;
    } catch (error) {
      this.logger.error(`爆款分析失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 基于分析结果生成变体
   *
   * 设计意图：
   *   - 读取已有分析记录，将 structure/style 作为上下文输入 LLM
   *   - 可选 productInfo 约束变体的产品方向
   *   - 解析 LLM 返回的 JSON 数组，写入 analysis.variants 字段
   */
  async generateVariants(dto: GenerateVariantsDto, userId?: string): Promise<ViralAnalysisEntity> {
    try {
      // owner 口径（Wave 8 复审 M-1）：仅可基于本人分析记录生成变体（防越权读+LLM 资源滥用）
      const where = userId ? { id: dto.analysisId, userId } : { id: dto.analysisId };
      const analysis = await this.analysisRepo.findOne({ where });
      if (!analysis) {
        throw new NotFoundException(`分析记录不存在: ${dto.analysisId}`);
      }

      const variantCount = dto.variantCount ? parseInt(dto.variantCount, 10) : 5;

      const prompt = `基于以下爆款内容分析结果，生成${variantCount}条内容变体。

原始结构：
${JSON.stringify(analysis.structure, null, 2)}

原始风格：
${JSON.stringify(analysis.style, null, 2)}

${dto.productInfo ? `我的产品信息：${dto.productInfo}` : ''}

请生成${variantCount}条变体，每条变体保持爆款结构但替换具体内容。按以下JSON格式输出：
[
  {
    "title": "标题",
    "hook": "开头钩子",
    "script": "完整脚本",
    "hashtags": ["标签1", "标签2"]
  }
]

只输出JSON数组，不要其他内容。`;

      const { content } = await this.llmRouter.chat(prompt, { tier: 'pro', maxTokens: 4096 });

      const variants = this.parseVariantsResult(content);

      analysis.variants = variants;
      const saved = await this.analysisRepo.save(analysis);

      this.logger.log(`爆款变体生成完成: ${saved.id}, 共${variants.length}条`);
      return saved;
    } catch (error) {
      this.logger.error(`爆款变体生成失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 查询爆款分析详情
   */
  async findOne(id: string, userId?: string): Promise<ViralAnalysisEntity> {
    try {
      // owner 口径（Wave 8 复审 M-1）：HTTP 直达时复合 userId（同模块 topic 查询口径）
      const where = userId ? { id, userId } : { id };
      const analysis = await this.analysisRepo.findOne({ where });
      if (!analysis) {
        throw new NotFoundException(`分析记录不存在: ${id}`);
      }
      return analysis;
    } catch (error) {
      this.logger.error(`查询爆款分析失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 解析爆款分析结果
   *
   * 设计意图：
   *   - 兼容 ```json``` 代码块包裹的响应
   *   - 解析失败时返回默认空值，避免抛错中断流程
   */
  private parseAnalysisResult(content: string): {
    structure: { hook: string; painPoint: string; solution: string; cta: string };
    style: { visualStyle: string; tone: string; pace: string };
    hashtags: string[];
  } {
    try {
      const jsonStr = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(jsonStr);
      return {
        structure: parsed.structure || { hook: '', painPoint: '', solution: '', cta: '' },
        style: parsed.style || { visualStyle: '', tone: '', pace: '' },
        hashtags: parsed.hashtags || [],
      };
    } catch {
      this.logger.warn('解析爆款分析结果失败，使用默认值');
      return {
        structure: { hook: '', painPoint: '', solution: '', cta: '' },
        style: { visualStyle: '', tone: '', pace: '' },
        hashtags: [],
      };
    }
  }

  /**
   * 解析爆款变体结果
   *
   * 设计意图：
   *   - LLM 返回 JSON 数组，解析失败时返回空数组
   */
  private parseVariantsResult(content: string): Array<Record<string, unknown>> {
    try {
      const jsonStr = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      return JSON.parse(jsonStr);
    } catch {
      this.logger.warn('解析爆款变体结果失败，返回空数组');
      return [];
    }
  }
}
