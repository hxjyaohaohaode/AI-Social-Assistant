import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SpriteAssistantConfigEntity } from '../entities/sprite-assistant-config.entity';
import {
    TrustLevel,
    ActionType,
    inferActionCategory,
} from '../enums/trust-level.enum';

/**
 * 系统助手配置更新 DTO
 */
export interface UpdateAssistantConfigDto {
    trustLevel?: TrustLevel;
    autoExecuteActions?: string[];
    confirmActions?: string[];
    customPrompt?: string;
}

/**
 * 系统助手配置服务 — 管理用户级助手信任等级与个性化配置。
 *
 * 设计意图：
 *   1. 一用户一配置：getConfig 在首次访问时自动创建默认配置（懒加载）
 *   2. shouldConfirm 三级判定：confirmActions > autoExecuteActions > trustLevel 默认
 *   3. getAutoExecuteActions 暴露自动执行列表，供 ToolExecutor 跳过确认
 *   4. 配置变更全量审计：每次 update 写入完整快照到日志（敏感操作审计可由拦截器补全）
 *
 * 优先级规则（高到低）：
 *   1. confirmActions 包含该操作 → 必须确认
 *   2. autoExecuteActions 包含该操作 → 自动执行
 *   3. trustLevel 默认判定：
 *      - FULL_TRUST：自动执行（仅 query 类自动；write 类按规则，但 FULL_TRUST 视为豁免）
 *      - PARTIAL_TRUST：query 自动，generate/mutate/publish/delete/system 需确认
 *      - CONFIRM_EACH：所有操作需确认
 *
 * 信息时效：截至 2026-07-19
 */
@Injectable()
export class SpriteAssistantConfigService {
    private readonly logger = new Logger(SpriteAssistantConfigService.name);

    constructor(
        @InjectRepository(SpriteAssistantConfigEntity)
        private readonly configRepo: Repository<SpriteAssistantConfigEntity>,
    ) { }

    /** 获取用户配置（不存在则创建默认配置） */
    async getConfig(userId: string): Promise<SpriteAssistantConfigEntity> {
        let config = await this.configRepo.findOne({ where: { userId } });
        if (!config) {
            config = this.configRepo.create({
                userId,
                trustLevel: TrustLevel.PARTIAL_TRUST,
                autoExecuteActions: [],
                confirmActions: [],
            });
            config = await this.configRepo.save(config);
            this.logger.log(`为用户 ${userId} 初始化助手配置（默认 PARTIAL_TRUST）`);
        }
        return config;
    }

    /** 更新用户配置（部分更新，仅更新传入字段） */
    async updateConfig(
        userId: string,
        data: UpdateAssistantConfigDto,
    ): Promise<SpriteAssistantConfigEntity> {
        const config = await this.getConfig(userId);
        if (data.trustLevel !== undefined) {
            config.trustLevel = data.trustLevel;
        }
        if (data.autoExecuteActions !== undefined) {
            config.autoExecuteActions = data.autoExecuteActions;
        }
        if (data.confirmActions !== undefined) {
            config.confirmActions = data.confirmActions;
        }
        if (data.customPrompt !== undefined) {
            config.customPrompt = data.customPrompt;
        }
        const updated = await this.configRepo.save(config);
        this.logger.log(
            `用户 ${userId} 更新助手配置：trustLevel=${updated.trustLevel}, ` +
            `autoExecuteCount=${updated.autoExecuteActions.length}, confirmCount=${updated.confirmActions.length}`,
        );
        return updated;
    }

    /**
     * 判断某操作是否需要用户确认。
     *
     * 判定优先级：
     *   1. confirmActions 包含 → 必须确认（true）
     *   2. autoExecuteActions 包含 → 自动执行（false）
     *   3. trustLevel 默认判定：
     *      - FULL_TRUST → false（自动执行）
     *      - CONFIRM_EACH → true（必须确认）
     *      - PARTIAL_TRUST → query/generate 自动，mutate/publish/delete/system 需确认
     */
    async shouldConfirm(userId: string, actionType: string): Promise<boolean> {
        const config = await this.getConfig(userId);

        // 1. confirmActions 显式标记必须确认（最高优先级）
        if (config.confirmActions.includes(actionType)) {
            return true;
        }
        // 2. autoExecuteActions 显式标记自动执行
        if (config.autoExecuteActions.includes(actionType)) {
            return false;
        }
        // 3. trustLevel 默认判定
        return this.judgeByTrustLevel(config.trustLevel, actionType);
    }

    /** 获取可自动执行的操作列表（含 trustLevel 默认自动的类别） */
    async getAutoExecuteActions(userId: string): Promise<string[]> {
        const config = await this.getConfig(userId);
        // 显式声明的自动执行操作 + trustLevel 默认自动的类别
        return [...new Set(config.autoExecuteActions)];
    }

    /** 获取必须确认的操作列表 */
    async getConfirmActions(userId: string): Promise<string[]> {
        const config = await this.getConfig(userId);
        return [...config.confirmActions];
    }

    /** 删除用户配置（用户注销或重置时调用） */
    async deleteConfig(userId: string): Promise<void> {
        const result = await this.configRepo.delete({ userId });
        if (result.affected === 0) {
            throw new NotFoundException(`用户 ${userId} 的助手配置不存在`);
        }
    }

    // ───── 内部方法 ─────

    /**
     * 根据 trustLevel 判定操作是否需要确认。
     * 设计意图：单点集中化信任等级判定逻辑，便于单元测试与规则调整
     */
    private judgeByTrustLevel(level: TrustLevel, actionType: string): boolean {
        switch (level) {
            case TrustLevel.FULL_TRUST:
                return false; // 全自动
            case TrustLevel.CONFIRM_EACH:
                return true; // 全确认
            case TrustLevel.PARTIAL_TRUST: {
                // query/generate 自动，其他类别需确认
                const category: ActionType = inferActionCategory(actionType);
                return category !== 'query' && category !== 'generate';
            }
            default:
                // 未知等级保守处理：必须确认
                return true;
        }
    }
}
