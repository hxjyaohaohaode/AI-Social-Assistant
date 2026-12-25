import { Injectable, Logger } from '@nestjs/common';
import { LLMRouterService } from '../../ai/services/llm-router.service';

@Injectable()
export class CompetitorAnalysisService {
  private readonly logger = new Logger(CompetitorAnalysisService.name);

  constructor(private readonly llmRouter: LLMRouterService) {}

  async analyzeCompetitor(
    competitorData: Record<string, unknown>[],
    platform: string,
  ): Promise<Record<string, unknown>> {
    try {
      const prompt = `分析以下${platform}平台竞品数据，给出策略建议：

竞品内容数量：${competitorData.length}
样本数据：${JSON.stringify(competitorData.slice(0, 5))}

请分析：
1. 内容特征
2. 互动策略
3. 发布频率
4. 优势与不足

以JSON格式返回分析结果。`;

      const result = await this.llmRouter.chat(prompt, {
        tier: 'flash',
        temperature: 0.5,
        maxTokens: 2048,
      });

      try {
        return JSON.parse(result.content);
      } catch {
        return { raw: result.content };
      }
    } catch (error) {
      this.logger.error(`竞品分析失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}
