import { Injectable, Logger } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { SuggestionService } from '../ai/services/suggestion.service';
import { LLMRouterService } from '../ai/services/llm-router.service';

/**
 * AI 洞察项结构
 * 字段对齐：前端 AIInsightPanel 的 InsightItem 接口
 */
export interface AiInsightItem {
  id?: string;
  type: 'opportunity' | 'warning' | 'suggestion';
  title: string;
  content: string;
}

@Injectable()
export class ReportGeneratorService {
  private readonly logger = new Logger(ReportGeneratorService.name);

  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly suggestionService: SuggestionService,
    private readonly llmRouter: LLMRouterService,
  ) { }

  async generateWeeklyReport(): Promise<Record<string, unknown>> {
    try {
      const overview = await this.analyticsService.getOverview();
      const trends = await this.analyticsService.getTrends(7);

      // P0-09: getOverview 返回 AnalyticsResult<OverviewData>，需解包 .data
      const overviewData = overview.data;
      const report = await this.suggestionService.generateWeeklyReport({
        totalContents: (overviewData?.totalContents as number) || 0,
        publishedContents: (overviewData?.publishedContents as number) || 0,
        avgEngagement: (overviewData?.avgEngagementRate as number) || 0,
        topContents: [],
        platformStats: {},
      });

      return {
        period: 'weekly',
        generatedAt: new Date(),
        overview,
        trends,
        aiReport: report,
      };
    } catch (error) {
      this.logger.error(`生成周报失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async generateMonthlyReport(): Promise<Record<string, unknown>> {
    try {
      const overview = await this.analyticsService.getOverview();
      const trends = await this.analyticsService.getTrends(30);

      return {
        period: 'monthly',
        generatedAt: new Date(),
        overview,
        trends,
      };
    } catch (error) {
      this.logger.error(`生成月报失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 导出报表为 PDF
   *
   * 使用 pdfkit 动态生成 PDF。pdfkit 未安装时抛出明确错误，提示安装命令。
   * 动态 require 避免未安装时影响 TypeScript 编译（require 返回 any）。
   *
   * @param type 报表类型：weekly | monthly
   * @returns PDF 文件 Buffer
   */
  async exportPdf(type: 'weekly' | 'monthly'): Promise<Buffer> {
    // 动态加载 pdfkit：未安装时 require 会抛错，此处捕获并转换为业务可读错误
    let PDFDocumentCtor: new (options?: Record<string, unknown>) => PdfDocumentLike;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      PDFDocumentCtor = require('pdfkit');
    } catch {
      throw new Error(
        'PDF 生成库 pdfkit 未安装，请在 backend 目录执行：npm install pdfkit',
      );
    }

    const report = type === 'weekly'
      ? await this.generateWeeklyReport()
      : await this.generateMonthlyReport();

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocumentCtor({ size: 'A4', margin: 50 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk?: Buffer) => { if (chunk) chunks.push(chunk); });
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const title = type === 'weekly' ? '周报' : '月报';

      doc.fontSize(22).fillColor('#1A1A1E').text(`${title} - 顺势而为智能体`, { align: 'center' });
      doc.moveDown();
      doc.fontSize(10).fillColor('#6B6A66').text(`生成时间：${new Date().toLocaleString('zh-CN')}`, { align: 'center' });
      doc.moveDown(2);

      // 数据概览
      const overview = (report.overview ?? {}) as Record<string, unknown>;
      doc.fontSize(16).fillColor('#1A1A1E').text('数据概览');
      doc.moveDown();
      doc.fontSize(11).fillColor('#3D3D3D');
      Object.entries(overview).forEach(([key, value]) => {
        doc.text(`${key}: ${value ?? '-'}`);
      });

      // 趋势数据
      doc.moveDown(2);
      doc.fontSize(16).fillColor('#1A1A1E').text('趋势数据');
      doc.moveDown();
      const trends = (report.trends ?? {}) as {
        dates?: string[];
        publishCounts?: number[];
        engagementRates?: number[];
      };
      if (trends.dates?.length) {
        doc.fontSize(10).fillColor('#3D3D3D');
        trends.dates.forEach((d, i) => {
          const count = trends.publishCounts?.[i] ?? 0;
          const rate = ((trends.engagementRates?.[i] ?? 0) * 100).toFixed(2);
          doc.text(`${d}    发布数: ${count}    互动率: ${rate}%`);
        });
      } else {
        doc.fontSize(10).fillColor('#8E8D89').text('暂无趋势数据');
      }

      // AI 分析报告
      if (report.aiReport) {
        doc.moveDown(2);
        doc.fontSize(16).fillColor('#1A1A1E').text('AI 分析报告');
        doc.moveDown();
        doc.fontSize(11).fillColor('#3D3D3D').text(String(report.aiReport));
      }

      doc.end();
    });
  }

  /**
   * 生成 AI 智能洞察（基于 LLM 真实分析）
   *
   * 取代前端规则文案：由后端 LLMRouter 调用大模型，基于真实数据概览与异常内容生成洞察。
   * 降级策略：LLM 不可用时返回默认提示，保证接口可用。
   */
  async generateAiInsights(): Promise<AiInsightItem[]> {
    try {
      const overview = await this.analyticsService.getOverview();
      const anomalies = await this.analyticsService.getAnomalies(7, 2);
      const anomalyList = Array.isArray(anomalies) ? anomalies : [];

      // P0-09: getOverview 返回 AnalyticsResult<OverviewData>，需解包 .data
      const overviewData = overview.data;

      const prompt = `你是数据分析专家。基于以下数据生成 3-5 条 AI 洞察（机会/预警/建议）。

数据概览：
- 总内容数：${overviewData?.totalContents ?? 0}
- 已发布：${overviewData?.publishedContents ?? 0}
- 平均互动率：${(((overviewData?.avgEngagementRate as number) ?? 0) * 100).toFixed(2)}%

异常内容（${anomalyList.length}条）：
${anomalyList.slice(0, 5).map((a: Record<string, unknown>) => `- ${a.c_title ?? '未命名'}（互动率 ${(((a.s_engagement_rate as number) ?? 0) * 100).toFixed(1)}%）`).join('\n')}

请按以下 JSON 数组格式输出，每条洞察包含 type(opportunity/warning/suggestion)、title、content：
[{"type":"opportunity","title":"...","content":"..."}]
只输出 JSON，不要其他内容。`;

      const { content } = await this.llmRouter.chat(prompt, { tier: 'flash', maxTokens: 800 });

      const jsonMatch = content.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed)) {
          return parsed.map((item: Record<string, unknown>, idx: number) => ({
            id: `ai-${idx}`,
            type: (item.type as AiInsightItem['type']) || 'suggestion',
            title: String(item.title ?? ''),
            content: String(item.content ?? ''),
          }));
        }
      }

      // JSON 解析失败降级
      return [{
        id: 'ai-fallback',
        type: 'suggestion',
        title: '数据趋势分析',
        content: content || '近期未检测到显著异常，建议持续监测并尝试新的内容形式以突破增长瓶颈。',
      }];
    } catch (error) {
      this.logger.error(`生成 AI 洞察失败: ${(error as Error).message}`);
      return [{
        id: 'ai-error',
        type: 'warning',
        title: '洞察生成失败',
        content: 'AI 洞察服务暂时不可用，请稍后重试。',
      }];
    }
  }
}

/**
 * pdfkit 文档实例的最小类型约束（动态 require 无类型声明时使用）
 * 仅声明 exportPdf 中实际调用的方法，避免 any 污染。
 */
interface PdfDocumentLike {
  on(event: 'data' | 'end' | 'error', listener: (arg?: Buffer) => void): PdfDocumentLike;
  fontSize(n: number): PdfDocumentLike;
  fillColor(color: string): PdfDocumentLike;
  text(text: string, opts?: Record<string, unknown>): PdfDocumentLike;
  moveDown(n?: number): PdfDocumentLike;
  end(): void;
}
