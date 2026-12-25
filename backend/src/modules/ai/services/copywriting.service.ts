import { Injectable, Logger, Optional, Inject } from '@nestjs/common';
import { LLMRouterService } from './llm-router.service';
import { CopywritingDto, CopyType } from '../dto/copywriting.dto';
import {
  COPYWRITING_PROMPTS,
  buildPromptFromType,
  CopyPromptParams,
} from '../prompts/copywriting-prompts';

/**
 * CollectionService 类型声明（可选注入）
 *
 * 设计意图：避免 AiModule 与 CollectionModule 循环依赖，使用 forwardRef + Optional 注入。
 * 当 CollectionModule 未导入或 CollectionService 不可用时，hotspotId 解析降级为空字符串。
 */
interface CollectionServiceLike {
  findContentById(id: string): Promise<{
    title?: string;
    description?: string;
    platform?: string;
    tags?: string[];
    topics?: string[];
  }>;
}

@Injectable()
export class CopywritingService {
  private readonly logger = new Logger(CopywritingService.name);

  constructor(
    private readonly llmRouter: LLMRouterService,
    @Optional() @Inject('CollectionServiceToken') private readonly collectionService?: CollectionServiceLike,
  ) {}

  async generate(dto: CopywritingDto): Promise<Record<string, unknown>> {
    try {
      const prompt = await this.buildPrompt(dto);

      const variantCount = dto.variantCount || 1;
      const results: Record<string, unknown>[] = [];

      for (let i = 0; i < variantCount; i++) {
        const result = await this.llmRouter.chat(prompt, {
          tier: 'pro',
          temperature: 0.8,
          maxTokens: 2048,
        });

        try {
          const parsed = JSON.parse(result.content);
          results.push(parsed);
        } catch {
          results.push({ raw: result.content });
        }
      }

      return variantCount === 1 ? results[0] : { variants: results };
    } catch (error) {
      this.logger.error(`文案生成失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 构造文案生成 prompt，供同步生成与流式生成复用
   *
   * 设计意图（Task 14）：
   *   1. 优先使用 copyType 走专属模板（7 种类型）
   *   2. copyType 未指定时降级到原平台级模板（向后兼容）
   *   3. hotspotId 始终尝试解析为文本并注入到 prompt
   */
  async buildPrompt(dto: CopywritingDto): Promise<string> {
    // 解析 hotspotId 为文本（无论是否指定 copyType 都需要）
    const hotspotText = await this.resolveHotspot(dto.hotspotId);

    if (dto.copyType) {
      const params: CopyPromptParams = {
        topic: dto.topic,
        style: dto.style,
        tone: dto.tone,
        keywords: dto.keywords || [],
        productInfo: dto.productInfo,
        referenceContent: dto.referenceContent,
        hotspot: hotspotText || undefined,
      };
      return buildPromptFromType(dto.copyType as CopyType, params);
    }

    // 降级路径：原平台级模板
    const promptKey = `${dto.platform}_review` as keyof typeof COPYWRITING_PROMPTS;
    const promptBuilder = COPYWRITING_PROMPTS[promptKey];
    if (!promptBuilder) {
      throw new Error(`不支持的平台: ${dto.platform}`);
    }

    const basePrompt = promptBuilder({
      topic: dto.topic,
      style: dto.style,
      tone: dto.tone,
      keywords: dto.keywords || [],
      productInfo: dto.productInfo,
      referenceContent: dto.referenceContent,
    });

    // 若有热点文本但走降级路径，追加到 prompt 末尾
    if (hotspotText) {
      return `${basePrompt}\n\n参考热点：${hotspotText}`;
    }
    return basePrompt;
  }

  /**
   * 解析 hotspotId 为可注入到 prompt 的文本
   *
   * 设计意图（Task 14 SubTask 14.2）：
   *   - 后端拉取采集内容，避免前端传递大段文本
   *   - CollectionService 不可用时静默降级（返回空字符串），不阻塞主流程
   */
  private async resolveHotspot(hotspotId?: string): Promise<string> {
    if (!hotspotId) return '';
    if (!this.collectionService) {
      this.logger.warn(`hotspotId=${hotspotId} 已传入，但 CollectionService 未注入，跳过解析`);
      return '';
    }
    try {
      const content = await this.collectionService.findContentById(hotspotId);
      const parts: string[] = [];
      if (content.title) parts.push(content.title);
      if (content.description) parts.push(content.description);
      if (content.tags?.length) parts.push(`标签：${content.tags.join('、')}`);
      if (content.topics?.length) parts.push(`话题：${content.topics.join('、')}`);
      return parts.join(' - ');
    } catch (err) {
      this.logger.warn(`解析 hotspotId=${hotspotId} 失败: ${(err as Error).message}`);
      return '';
    }
  }
}
