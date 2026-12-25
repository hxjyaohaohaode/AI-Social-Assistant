/**
 * 素材识别服务
 *
 * 设计意图：
 *   1. 支持 4 种识别模式（从 settings 读取）：
 *      - manual: 纯人工标注，不调用 AI
 *      - multi_vision: 多视觉模型识别
 *      - manual_single: 人工 + 单一视觉模型
 *      - manual_multi: 人工 + 多视觉模型
 *   2. 集成通义千问VL/智谱GLM-4.6V/豆包Seed-1.6-Vision（通过 LLMRouterService）
 *   3. 识别后自动生成 11 维标签：人物/场景/动作/道具/情绪/品牌/时间/光线/构图/风格/自定义
 *   4. 降级策略：AI 调用失败时返回空标签 + 错误日志，不阻塞流程
 *
 * 信息时效：截至 2026-07-18，基于各厂商官方文档
 */
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs/promises';
import * as path from 'path';
import { SmartAssetEntity } from '../entities/smart-asset.entity';
import { SmartAssetTagEntity, AssetTagType } from '../entities/smart-asset-tag.entity';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { SettingsService } from '../../settings/settings.service';

/** 识别模式 */
export type RecognitionMode = 'manual' | 'multi_vision' | 'manual_single' | 'manual_multi';

/** 识别结果 */
export interface RecognitionResult {
  assetId: string;
  mode: RecognitionMode;
  tags: Array<{
    tagType: AssetTagType;
    tagValue: string;
    confidence: number;
  }>;
  /** 是否需要人工补充 */
  needsManualReview: boolean;
  /** 识别耗时（毫秒） */
  duration: number;
  /** 错误信息（若有） */
  error?: string;
}

/** 视觉识别 Prompt */
const VISION_PROMPT = `你是一个专业的图像分析师。请分析这张图片，提取以下维度的标签信息。

请以JSON格式返回，格式如下：
{"tags":[{"tagType":"person","tagValue":"人物名称","confidence":0.95},{"tagType":"scene","tagValue":"场景","confidence":0.9}]}

标签维度说明：
- person: 画面中出现的人物（如有名请写名字，否则描述外观特征）
- scene: 场景（如"室内客厅"、"户外街道"）
- action: 正在执行的动作（如"奔跑"、"微笑"）
- prop: 道具或物品（如"手机"、"咖啡杯"）
- emotion: 情绪氛围（如"欢快"、"忧郁"）
- brand: 可识别的品牌
- time: 拍摄时间特征（如"白天"、"夜晚"）
- light: 光线条件（如"自然光"、"逆光"）
- composition: 构图方式（如"三分法"、"特写"）
- style: 视觉风格（如"写实"、"卡通"）

只返回JSON，不要其他文字。`;

@Injectable()
export class AssetRecognitionService {
  private readonly logger = new Logger(AssetRecognitionService.name);

  constructor(
    @InjectRepository(SmartAssetEntity)
    private readonly assetRepo: Repository<SmartAssetEntity>,
    @InjectRepository(SmartAssetTagEntity)
    private readonly tagRepo: Repository<SmartAssetTagEntity>,
    private readonly llmRouter: LLMRouterService,
    private readonly settingsService: SettingsService,
  ) {}

  /**
   * 触发素材 AI 识别
   * @param assetId 素材 ID
   * @param forceMode 强制模式（可选，覆盖 settings 配置）
   */
  async recognizeAsset(
    assetId: string,
    forceMode?: RecognitionMode,
    userId?: string,
  ): Promise<RecognitionResult> {
    const startTime = Date.now();
    const mode = forceMode || (await this.getRecognitionMode());

    // 纯人工模式：不调用 AI
    if (mode === 'manual') {
      return {
        assetId,
        mode,
        tags: [],
        needsManualReview: true,
        duration: Date.now() - startTime,
      };
    }

    try {
      // 读取素材记录（owner 口径 H-2：HTTP 直达时复合 userId，防越权识别他人素材）
      const where = userId ? { id: assetId, userId } : { id: assetId };
      const asset = await this.assetRepo.findOne({ where });
      if (!asset) {
        throw new Error(`素材不存在: ${assetId}`);
      }
      if (asset.type !== 'image') {
        return {
          assetId,
          mode,
          tags: [],
          needsManualReview: true,
          duration: Date.now() - startTime,
          error: '当前仅支持图片识别，视频暂不支持',
        };
      }

      // 读取文件为 Buffer
      const fileBuffer = await this.readFileBuffer(asset.filePath);

      // 调用视觉模型
      const tags = await this.callVisionModel(fileBuffer, mode);

      // 保存标签到数据库
      await this.saveTags(assetId, tags, 'ai');

      const needsReview = mode === 'manual_single' || mode === 'manual_multi';
      return {
        assetId,
        mode,
        tags,
        needsManualReview: needsReview,
        duration: Date.now() - startTime,
      };
    } catch (error) {
      this.logger.error(
        `素材识别失败: ${assetId} - ${(error as Error).message}`,
        (error as Error).stack,
      );
      return {
        assetId,
        mode,
        tags: [],
        needsManualReview: true,
        duration: Date.now() - startTime,
        error: (error as Error).message,
      };
    }
  }

  /** 从 settings 读取识别模式 */
  private async getRecognitionMode(): Promise<RecognitionMode> {
    try {
      const settings = await this.settingsService.getAll();
      const mode = settings['smart_asset_recognition_mode'] as RecognitionMode;
      const validModes: RecognitionMode[] = [
        'manual', 'multi_vision', 'manual_single', 'manual_multi',
      ];
      return validModes.includes(mode) ? mode : 'manual_single';
    } catch {
      // 降级为人工+单一模型
      return 'manual_single';
    }
  }

  /** 读取文件为 Buffer */
  private async readFileBuffer(relativePath: string): Promise<Buffer> {
    const absPath = path.join(process.cwd(), relativePath);
    return fs.readFile(absPath);
  }

  /**
   * 调用视觉模型识别
   *
   * 策略说明：
   *   - multi_vision / manual_multi: 调用两次（balanced + high-quality），合并结果
   *   - manual_single: 调用一次（balanced）
   */
  private async callVisionModel(
    image: Buffer,
    mode: RecognitionMode,
  ): Promise<Array<{ tagType: AssetTagType; tagValue: string; confidence: number }>> {
    const useMulti = mode === 'multi_vision' || mode === 'manual_multi';
    const strategies: Array<'balanced' | 'high-quality'> = useMulti
      ? ['balanced', 'high-quality']
      : ['balanced'];

    const allTags: Array<{ tagType: AssetTagType; tagValue: string; confidence: number }> = [];

    for (const strategy of strategies) {
      try {
        const result = await this.llmRouter.vision(image, VISION_PROMPT, {
          strategy,
          timeout: 30000,
        });
        const parsed = this.parseVisionResponse(result.content);
        allTags.push(...parsed);
      } catch (error) {
        this.logger.warn(
          `视觉模型调用失败 (${strategy}): ${(error as Error).message}`,
        );
      }
    }

    // 合并去重：相同 tagType+tagValue 取平均置信度
    return this.mergeTags(allTags);
  }

  /**
   * 解析视觉模型返回的 JSON
   * 降级策略：解析失败时返回空数组
   */
  private parseVisionResponse(
    content: string,
  ): Array<{ tagType: AssetTagType; tagValue: string; confidence: number }> {
    try {
      // 提取 JSON 部分（兼容模型可能返回的 markdown 代码块）
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return [];
      const parsed = JSON.parse(jsonMatch[0]) as {
        tags?: Array<{ tagType: string; tagValue: string; confidence?: number }>;
      };
      if (!parsed.tags || !Array.isArray(parsed.tags)) return [];

      const validTypes: AssetTagType[] = [
        'person', 'scene', 'action', 'prop', 'emotion',
        'brand', 'time', 'light', 'composition', 'style', 'custom',
      ];
      return parsed.tags
        .filter((t) => validTypes.includes(t.tagType as AssetTagType) && t.tagValue)
        .map((t) => ({
          tagType: t.tagType as AssetTagType,
          tagValue: t.tagValue,
          confidence: typeof t.confidence === 'number' ? t.confidence : 0.8,
        }));
    } catch (error) {
      this.logger.warn(`视觉模型响应解析失败: ${(error as Error).message}`);
      return [];
    }
  }

  /** 合并去重标签 */
  private mergeTags(
    tags: Array<{ tagType: AssetTagType; tagValue: string; confidence: number }>,
  ): Array<{ tagType: AssetTagType; tagValue: string; confidence: number }> {
    const map = new Map<string, { tagType: AssetTagType; tagValue: string; confidence: number }>();
    for (const tag of tags) {
      const key = `${tag.tagType}:${tag.tagValue}`;
      const existing = map.get(key);
      if (existing) {
        existing.confidence = (existing.confidence + tag.confidence) / 2;
      } else {
        map.set(key, { ...tag });
      }
    }
    return Array.from(map.values());
  }

  /** 保存标签到数据库 */
  async saveTags(
    assetId: string,
    tags: Array<{ tagType: AssetTagType; tagValue: string; confidence?: number }>,
    source: 'manual' | 'ai',
  ): Promise<SmartAssetTagEntity[]> {
    try {
      const entities = tags.map((t) =>
        this.tagRepo.create({
          assetId,
          tagType: t.tagType,
          tagValue: t.tagValue,
          confidence: t.confidence ?? null,
          source,
        }),
      );
      return this.tagRepo.save(entities);
    } catch (error) {
      this.logger.error(`保存标签失败: ${(error as Error).message}`);
      throw error;
    }
  }
}
