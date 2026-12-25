/**
 * AI 生成历史记录服务
 *
 * 设计意图：
 *   1. 将 AiGenerationService 的历史 CRUD 职责剥离，避免主服务文件超 300 行
 *   2. 提供分页查询、详情、软删除等基础能力
 *   3. 软删除采用 TypeORM softRemove，配合 @DeleteDateColumn 实现回收站
 *
 * 注意：本服务与 AiGenerationService 共享 AiGenerationHistoryEntity 仓储
 *
 * 信息时效：截至 2026-07-18
 */
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiGenerationHistoryEntity, AiModelProvider } from '../entities/ai-generation-history.entity';
import { HistoryQueryDto } from '../dto/ai-generation.dto';

@Injectable()
export class AiHistoryService {
  constructor(
    @InjectRepository(AiGenerationHistoryEntity)
    private readonly historyRepo: Repository<AiGenerationHistoryEntity>,
  ) { }

  /** 创建历史记录 */
  async create(params: {
    userId: string;
    provider: AiModelProvider;
    modelName: string;
    resultType: 'text' | 'image' | 'video' | 'audio';
    prompt: string;
    parameters: Record<string, unknown>;
    negativePrompt?: string;
  }): Promise<AiGenerationHistoryEntity> {
    const history = this.historyRepo.create({
      userId: params.userId,
      modelProvider: params.provider,
      modelName: params.modelName,
      prompt: params.prompt,
      negativePrompt: params.negativePrompt,
      parameters: params.parameters,
      resultType: params.resultType,
      status: 'pending',
    });
    return this.historyRepo.save(history);
  }

  /** 标记完成 */
  async complete(
    id: string,
    content: string,
    urls: string[],
    cost: { tokens?: number; seconds?: number; cents?: number },
  ): Promise<void> {
    await this.historyRepo.update(id, {
      status: 'completed',
      resultUrls: urls.length > 0 ? urls : content ? [content] : [],
      cost,
    });
  }

  /** 标记失败 */
  async fail(id: string, errorMessage: string): Promise<void> {
    await this.historyRepo.update(id, { status: 'failed', errorMessage });
  }

  /** 更新为处理中 */
  async markProcessing(id: string, extraParams?: Record<string, unknown>): Promise<void> {
    if (extraParams) {
      // TypeORM 0.3.20 的 update 类型签名 _QueryDeepPartialEntity 对 Record<string, unknown> 类型推导不友好，
      // simple-json 列在 update 时类型不匹配（已知问题，参考 typeorm#5449/#10578）
      // 解决方案：使用 as never 类型断言绕过 update 类型的严格检查，运行时行为正确
      await this.historyRepo.update(id, {
        status: 'processing',
        parameters: extraParams as never,
      });
    } else {
      await this.historyRepo.update(id, { status: 'processing' });
    }
  }

  /** 分页查询（仅本人） */
  async findAll(
    userId: string,
    query: HistoryQueryDto,
  ): Promise<{ items: AiGenerationHistoryEntity[]; total: number }> {
    const page = query.page || 1;
    const pageSize = query.pageSize || 20;
    const qb = this.historyRepo
      .createQueryBuilder('h')
      .where('h.user_id = :userId', { userId })
      .orderBy('h.created_at', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    if (query.provider) qb.andWhere('h.model_provider = :p', { p: query.provider });
    if (query.resultType) qb.andWhere('h.result_type = :rt', { rt: query.resultType });
    if (query.status) qb.andWhere('h.status = :s', { s: query.status });

    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }

  /** 详情（含归属校验） */
  async findOne(id: string, userId: string): Promise<AiGenerationHistoryEntity> {
    const item = await this.historyRepo.findOne({ where: { id } });
    if (!item || item.userId !== userId) {
      throw new NotFoundException(`历史记录 ${id} 不存在`);
    }
    return item;
  }

  /** 软删除（写入回收站） */
  async remove(id: string, userId: string): Promise<void> {
    const item = await this.findOne(id, userId);
    await this.historyRepo.softRemove(item);
  }
}
