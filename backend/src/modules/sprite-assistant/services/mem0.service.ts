import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, LessThanOrEqual } from 'typeorm';
import { SpriteMemoryEntity } from '../entities/sprite-memory.entity';
import {
    tokenize,
    termFrequency,
    inverseDocumentFrequency,
    tfidfVector,
    cosineSimilarity,
} from '../utils/tfidf.util';

/**
 * mem0 长期记忆服务
 *
 * 设计理念（参考 mem0 项目）：
 * - 跨会话存储用户偏好 / 历史决策 / 交互摘要
 * - 检索基于 TF-IDF + 余弦相似度（无外部向量数据库依赖）
 * - 提供增 / 改 / 删 / 查 / 检索五类操作
 *
 * 局限性声明：TF-IDF 是基于词频的浅层语义匹配，无法理解同义词与上下文；
 * 后续可在不改动接口的前提下替换为 ONNX 嵌入模型。[未经外部交叉验证]
 */
@Injectable()
export class Mem0Service {
    private readonly logger = new Logger(Mem0Service.name);

    constructor(
        @InjectRepository(SpriteMemoryEntity)
        private readonly memoryRepo: Repository<SpriteMemoryEntity>,
    ) { }

    /** 添加记忆：自动计算 TF-IDF 向量并持久化 */
    async add(
        userId: string,
        content: string,
        metadata: Record<string, unknown> = {},
        memoryType: SpriteMemoryEntity['memoryType'] = 'general',
        importance = 0.5,
    ): Promise<SpriteMemoryEntity> {
        try {
            const tokens = tokenize(content);
            const tf = termFrequency(tokens);
            // 单条记录入库时无法计算全局 IDF，使用对自身 token 的 1.0 IDF 兜底
            // 真正的 IDF 权重在 search 阶段基于全量记忆重算（见 buildIdf）
            const idf = inverseDocumentFrequency([tokens]);
            const embedding = tfidfVector(tf, idf);

            const entity = this.memoryRepo.create({
                userId,
                content,
                metadata,
                memoryType,
                importance,
                embedding,
            });
            const saved = await this.memoryRepo.save(entity);
            this.logger.log(`添加记忆: userId=${userId} type=${memoryType}`);
            return saved;
        } catch (error) {
            this.logger.error(`添加记忆失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /** 检索相关记忆：基于余弦相似度排序，返回 Top-K */
    async search(
        userId: string,
        query: string,
        topK = 5,
    ): Promise<Array<{ memory: SpriteMemoryEntity; score: number }>> {
        try {
            const memories = await this.memoryRepo.find({
                where: { userId },
                order: { importance: 'DESC' },
                take: 500,
            });
            if (memories.length === 0) return [];

            // 基于全量记忆重算 IDF，提升检索准确性
            const idf = inverseDocumentFrequency(memories.map((m) => tokenize(m.content)));
            const queryVec = tfidfVector(termFrequency(tokenize(query)), idf);

            const scored = memories
                .map((m) => {
                    // 若记忆自身 embedding 已过期（IDF 漂移），用最新 idf 重算
                    const vec = tfidfVector(termFrequency(tokenize(m.content)), idf);
                    return { memory: m, score: cosineSimilarity(queryVec, vec) };
                })
                .filter((x) => x.score > 0.05)
                .sort((a, b) => b.score - a.score)
                .slice(0, topK);

            // 更新最近访问时间（异步不阻塞返回）
            const ids = scored.map((s) => s.memory.id);
            if (ids.length > 0) {
                await this.memoryRepo
                    .createQueryBuilder()
                    .update()
                    .set({ lastAccessedAt: new Date() })
                    .where('id IN (:...ids)', { ids })
                    .execute()
                    .catch((err) => this.logger.warn(`更新访问时间失败: ${err.message}`));
            }
            return scored;
        } catch (error) {
            this.logger.error(`检索记忆失败: ${(error as Error).message}`, (error as Error).stack);
            return [];
        }
    }

    /**
     * 更新记忆（2026-08-23 IDOR 修复）：必须携带 userId 复合查询，
     * 仅凭 id 无法定位他人记忆，非 owner 视为不存在返回 null。
     */
    async update(
        userId: string,
        id: string,
        content: string,
        metadata?: Record<string, unknown>,
    ): Promise<SpriteMemoryEntity | null> {
        try {
            const existing = await this.memoryRepo.findOne({ where: { id, userId } });
            if (!existing) return null;
            const tokens = tokenize(content);
            const idf = inverseDocumentFrequency([tokens]);
            existing.content = content;
            existing.embedding = tfidfVector(termFrequency(tokens), idf);
            if (metadata) existing.metadata = { ...existing.metadata, ...metadata };
            return await this.memoryRepo.save(existing);
        } catch (error) {
            this.logger.error(`更新记忆失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /** 删除记忆（2026-08-23 IDOR 修复）：复合 {id, userId} 条件，越权等同不存在。 */
    async delete(userId: string, id: string): Promise<boolean> {
        try {
            const result = await this.memoryRepo.delete({ id, userId });
            return (result.affected || 0) > 0;
        } catch (error) {
            this.logger.error(`删除记忆失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /** 获取用户全部记忆（分页 + 关键字过滤） */
    async list(
        userId: string,
        options: { keyword?: string; memoryType?: string; limit?: number; offset?: number } = {},
    ): Promise<{ items: SpriteMemoryEntity[]; total: number }> {
        const { keyword, memoryType, limit = 20, offset = 0 } = options;
        const qb = this.memoryRepo
            .createQueryBuilder('m')
            .where('m.user_id = :userId', { userId })
            .orderBy('m.created_at', 'DESC')
            .skip(offset)
            .take(limit);
        if (keyword) {
            qb.andWhere('m.content LIKE :kw', { kw: `%${keyword}%` });
        }
        if (memoryType) {
            qb.andWhere('m.memory_type = :type', { type: memoryType });
        }
        const [items, total] = await qb.getManyAndCount();
        return { items, total };
    }

    /** 衰减低重要度且长期未访问的记忆（供 cron 调用） */
    async decayOldMemories(daysOld = 30): Promise<number> {
        try {
            const threshold = new Date(Date.now() - daysOld * 86400_000);
            const result = await this.memoryRepo.delete({
                importance: LessThanOrEqual(0.2),
                lastAccessedAt: LessThanOrEqual(threshold) as never,
            });
            return result.affected || 0;
        } catch (error) {
            this.logger.warn(`记忆衰减失败: ${(error as Error).message}`);
            return 0;
        }
    }

    /** 按 content 关键字模糊检索（备份手段，当语义检索为空时使用） */
    async findByKeyword(userId: string, keyword: string): Promise<SpriteMemoryEntity[]> {
        return this.memoryRepo.find({
            where: { userId, content: Like(`%${keyword}%`) },
            order: { createdAt: 'DESC' },
            take: 10,
        });
    }

    // ====== Task 25.1: 记忆与知识系统扩展接口 ======

    /**
     * Task 25.1: 存储记忆（带 category 分类）
     * category 映射到内部 memoryType，保持实体向后兼容
     */
    async storeMemory(
        userId: string,
        memory: { content: string; category: MemoryCategory; importance?: number; metadata?: Record<string, unknown> },
    ): Promise<SpriteMemoryEntity> {
        const memoryType = this.categoryToMemoryType(memory.category);
        return this.add(
            userId,
            memory.content,
            memory.metadata || {},
            memoryType,
            memory.importance ?? 0.5,
        );
    }

    /** Task 25.1: 检索相关记忆（storeMemory 的检索对应方法） */
    async retrieveMemories(
        userId: string,
        query: string,
        limit = 5,
    ): Promise<SpriteMemoryEntity[]> {
        const results = await this.search(userId, query, limit);
        return results.map((r) => r.memory);
    }

    /** Task 25.1: 更新记忆（部分字段更新，仅本人记忆可改） */
    async updateMemory(
        userId: string,
        id: string,
        updates: { content?: string; importance?: number; metadata?: Record<string, unknown> },
    ): Promise<SpriteMemoryEntity | null> {
        if (updates.content) {
            return this.update(userId, id, updates.content, updates.metadata);
        }
        // 仅更新 importance / metadata（复合 userId 防越权）
        const existing = await this.memoryRepo.findOne({ where: { id, userId } });
        if (!existing) return null;
        if (updates.importance !== undefined) existing.importance = updates.importance;
        if (updates.metadata) existing.metadata = { ...existing.metadata, ...updates.metadata };
        return this.memoryRepo.save(existing);
    }

    /** Task 25.1: 遗忘记忆（删除的语义化别名，仅本人记忆可删） */
    async forgetMemory(userId: string, id: string): Promise<boolean> {
        return this.delete(userId, id);
    }

    /**
     * Task 25.1: 自动记忆提取
     * 从对话中提取值得记忆的信息（偏好 / 决策 / 历史 / 技能）
     *
     * 设计意图：
     * - 基于关键词模式匹配，识别对话中的记忆信号
     * - 生产环境应调用 LLM 进行语义提取
     * 局限性声明：当前为规则匹配，准确率有限。[未经外部交叉验证]
     */
    async analyzeAndStore(
        userId: string,
        conversation: Array<{ role: 'user' | 'assistant'; content: string }>,
    ): Promise<SpriteMemoryEntity[]> {
        const extracted: Array<{ content: string; category: MemoryCategory; importance: number }> = [];
        const userMessages = conversation.filter((m) => m.role === 'user');

        for (const msg of userMessages) {
            const content = msg.content;
            // 偏好信号：用户表达喜欢 / 不喜欢 / 习惯
            if (/我喜欢|我不喜欢|我习惯|我偏好|我希望|我不希望/.test(content)) {
                extracted.push({ content: content.slice(0, 200), category: 'preference', importance: 0.8 });
            }
            // 决策信号：用户做出决定
            else if (/我决定|我选择|确认|就这样|定了|采用/.test(content)) {
                extracted.push({ content: content.slice(0, 200), category: 'decision', importance: 0.9 });
            }
            // 技能信号：用户询问如何做某事
            else if (/怎么|如何|怎样|教程|步骤|方法/.test(content)) {
                extracted.push({ content: content.slice(0, 200), category: 'skill', importance: 0.6 });
            }
        }

        // 去重后存储
        const stored: SpriteMemoryEntity[] = [];
        const seen = new Set<string>();
        for (const item of extracted) {
            const key = item.content.slice(0, 50);
            if (seen.has(key)) continue;
            seen.add(key);
            try {
                const entity = await this.storeMemory(userId, item);
                stored.push(entity);
            } catch (error) {
                this.logger.warn(`自动记忆提取存储失败: ${(error as Error).message}`);
            }
        }

        this.logger.log(`自动记忆提取: userId=${userId} 提取 ${stored.length} 条记忆`);
        return stored;
    }

    /** category 到 memoryType 的映射 */
    private categoryToMemoryType(category: MemoryCategory): SpriteMemoryEntity['memoryType'] {
        const mapping: Record<MemoryCategory, SpriteMemoryEntity['memoryType']> = {
            preference: 'preference',
            decision: 'decision',
            history: 'summary',
            skill: 'fact',
        };
        return mapping[category] ?? 'general';
    }
}

/** Task 25.1: 记忆分类（任务要求） */
export type MemoryCategory = 'preference' | 'decision' | 'history' | 'skill';
