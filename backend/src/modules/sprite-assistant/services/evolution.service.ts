import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SpriteEvolutionEntity } from '../entities/sprite-evolution.entity';

/**
 * 自我进化服务
 *
 * 设计意图：
 * - 每次对话后总结经验（成功模式 / 失败教训）
 * - 更新 prompt 模板（基于反馈强化学习）
 * - 更新知识库（基于新学到的信息）
 * - 记录进化历史（版本 / 变更内容 / 效果评估）
 *
 * 局限性声明：当前为基于规则的轻量进化；真正的强化学习需要离线训练 pipeline，
 * 后续可替换 recordOutcome 的实现而不影响接口。[未经外部交叉验证]
 */
export interface EvolutionStatus {
    currentVersion: number;
    totalEvolutions: number;
    activeCount: number;
    lastEvolutionAt: string | null;
    recentPatterns: SpriteEvolutionEntity[];
}

export interface LessonInput {
    /** 对话或任务的输入摘要 */
    input: string;
    /** 实际产生的输出 */
    output: string;
    /** 用户反馈：满意 / 不满意 / 中性 */
    feedback: 'like' | 'dislike' | 'neutral';
    /** 是否产生了错误 */
    hasError: boolean;
    /** 错误信息（如有） */
    errorMessage?: string;
}

export interface EvolutionDecision {
    shouldEvolve: boolean;
    changeType: SpriteEvolutionEntity['changeType'];
    changeContent: string;
    changeDiff?: { before: unknown; after: unknown };
}

/** 维护在内存中的 prompt 模板（实际生产应放 Redis 或 KV 存储） */
const PROMPT_TEMPLATES: Record<string, string> = {
    default: '你是一个智能助手，请基于用户输入提供准确、简洁的回答。',
    copywriting: '你是营销文案专家，根据主题生成富有吸引力的内容。',
    analysis: '你是数据分析专家，基于数据给出可执行的洞察。',
};

@Injectable()
export class EvolutionService {
    private readonly logger = new Logger(EvolutionService.name);

    constructor(
        @InjectRepository(SpriteEvolutionEntity)
        private readonly evolutionRepo: Repository<SpriteEvolutionEntity>,
    ) { }

    /** 获取当前进化状态 */
    async getStatus(): Promise<EvolutionStatus> {
        const total = await this.evolutionRepo.count();
        const active = await this.evolutionRepo.count({ where: { isActive: true } });
        const latest = await this.evolutionRepo.findOne({
            where: { isActive: true },
            order: { version: 'DESC' },
        });
        const recentPatterns = await this.evolutionRepo.find({
            where: { changeType: 'success_pattern' },
            order: { createdAt: 'DESC' },
            take: 5,
        });
        return {
            currentVersion: latest?.version || 0,
            totalEvolutions: total,
            activeCount: active,
            lastEvolutionAt: latest?.appliedAt?.toISOString() || latest?.createdAt?.toISOString() || null,
            recentPatterns,
        };
    }

    /** 获取进化历史 */
    async getHistory(limit = 50): Promise<SpriteEvolutionEntity[]> {
        return this.evolutionRepo.find({
            order: { version: 'DESC' },
            take: limit,
        });
    }

    /**
     * 记录对话结果并触发进化评估
     * - 若判定需要进化，写入新的进化记录
     * - 返回进化决策供调用方参考
     */
    async recordOutcome(lesson: LessonInput): Promise<EvolutionDecision> {
        try {
            const decision = this.evaluateLesson(lesson);
            if (!decision.shouldEvolve) return decision;

            const nextVersion = (await this.getCurrentVersion()) + 1;
            const entity = this.evolutionRepo.create({
                version: nextVersion,
                changeType: decision.changeType,
                changeContent: decision.changeContent,
                changeDiff: decision.changeDiff,
                appliedAt: new Date(),
                isActive: true,
            });
            await this.evolutionRepo.save(entity);
            this.logger.log(`进化触发: v${nextVersion} type=${decision.changeType}`);
            return decision;
        } catch (error) {
            this.logger.error(`记录进化失败: ${(error as Error).message}`, (error as Error).stack);
            return {
                shouldEvolve: false,
                changeType: 'failure_lesson',
                changeContent: '进化评估失败',
            };
        }
    }

    /**
     * 获取当前生效的 prompt 模板
     * - 调用方可基于此模板拼接具体任务的 prompt
     */
    getPromptTemplate(taskType: string = 'default'): string {
        return PROMPT_TEMPLATES[taskType] || PROMPT_TEMPLATES.default;
    }

    /** 手动更新 prompt 模板（管理员操作） */
    updatePromptTemplate(taskType: string, newTemplate: string): void {
        const before = PROMPT_TEMPLATES[taskType];
        PROMPT_TEMPLATES[taskType] = newTemplate;
        this.logger.log(`Prompt 模板更新: ${taskType}`);
        // 同时落库一条 evolution 记录（异步，不阻塞返回）
        this.recordManualEvolution({
            changeType: 'prompt_update',
            changeContent: `更新 prompt 模板: ${taskType}`,
            changeDiff: { before, after: newTemplate },
        }).catch((err) => this.logger.warn(`手动进化落库失败: ${err.message}`));
    }

    private async recordManualEvolution(input: {
        changeType: SpriteEvolutionEntity['changeType'];
        changeContent: string;
        changeDiff?: { before: unknown; after: unknown };
    }): Promise<void> {
        const nextVersion = (await this.getCurrentVersion()) + 1;
        const entity = this.evolutionRepo.create({
            version: nextVersion,
            changeType: input.changeType,
            changeContent: input.changeContent,
            changeDiff: input.changeDiff,
            appliedAt: new Date(),
            isActive: true,
        });
        await this.evolutionRepo.save(entity);
    }

    /**
     * 评估单次对话是否需要触发进化
     * 规则：
     * - 失败 + 错误：记录失败教训
     * - 点踩：记录失败教训
     * - 点赞：记录成功模式（仅当输出长度 ≥ 50 字符，避免噪声）
     */
    private evaluateLesson(lesson: LessonInput): EvolutionDecision {
        if (lesson.hasError || lesson.feedback === 'dislike') {
            return {
                shouldEvolve: true,
                changeType: 'failure_lesson',
                changeContent: `输入: ${lesson.input.slice(0, 100)} | 错误: ${lesson.errorMessage || '用户反馈不满意'}`,
            };
        }
        if (lesson.feedback === 'like' && lesson.output.length >= 50) {
            return {
                shouldEvolve: true,
                changeType: 'success_pattern',
                changeContent: `成功模式: 输入「${lesson.input.slice(0, 80)}」→ 输出「${lesson.output.slice(0, 80)}」`,
            };
        }
        return {
            shouldEvolve: false,
            changeType: 'success_pattern',
            changeContent: '无需进化',
        };
    }

    private async getCurrentVersion(): Promise<number> {
        const latest = await this.evolutionRepo.findOne({
            order: { version: 'DESC' },
        });
        return latest?.version || 0;
    }
}
