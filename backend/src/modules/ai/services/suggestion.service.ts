import { Injectable, Logger } from '@nestjs/common';
import { LLMRouterService } from './llm-router.service';
import { ANALYSIS_PROMPTS } from '../prompts/analysis-prompts';

@Injectable()
export class SuggestionService {
  private readonly logger = new Logger(SuggestionService.name);

  constructor(private readonly llmRouter: LLMRouterService) {}

  async generateWeeklyReport(data: {
    totalContents: number;
    publishedContents: number;
    avgEngagement: number;
    topContents: Record<string, unknown>[];
    platformStats: Record<string, unknown>;
  }): Promise<Record<string, unknown>> {
    try {
      const prompt = ANALYSIS_PROMPTS.weeklyReport(data);
      const result = await this.llmRouter.chat(prompt, {
        tier: 'pro',
        temperature: 0.5,
        maxTokens: 4096,
      });

      try {
        return JSON.parse(result.content);
      } catch {
        return { raw: result.content };
      }
    } catch (error) {
      this.logger.error(`生成周报失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async generateSuggestions(context: {
    platform: string;
    recentPerformance: Record<string, unknown>;
    targetMetrics: Record<string, unknown>;
  }): Promise<string[]> {
    try {
      const prompt = `基于以下运营数据，给出5条具体的优化建议：

平台：${context.platform}
近期表现：${JSON.stringify(context.recentPerformance)}
目标指标：${JSON.stringify(context.targetMetrics)}

请以JSON数组格式返回5条建议，每条建议不超过50字。`;

      const result = await this.llmRouter.chat(prompt, {
        tier: 'flash',
        temperature: 0.7,
        maxTokens: 1024,
      });

      try {
        return JSON.parse(result.content);
      } catch {
        return [result.content];
      }
    } catch (error) {
      this.logger.error(`生成建议失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
