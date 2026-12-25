import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemSettingEntity } from '../../settings/settings.entity';

/**
 * 信任等级三档权限服务
 *
 * 设计意图：
 * - 完全信任（auto）：查询类操作自动执行
 * - 部分信任（confirm）：修改类操作执行前简短确认
 * - 每次确认（always）：危险操作必须明确确认
 * - 用户可在设置中配置每个操作的信任等级
 *
 * 2026-08-23 越权修复：
 * - 配置从"进程级全局单例"改为 per-user 隔离：任何用户只能读取/影响自己的配置
 * - 持久化到 system_settings 表（key = sprite_trust_config:<userId>，value = JSON），
 *   进程重启后用户配置不再丢失；内存仅作读缓存
 * - updateConfig 对 levels/overrides 的取值做白名单校验，防止写入非法等级
 */
export type TrustLevel = 'auto' | 'confirm' | 'always';

export type OperationCategory =
    | 'query' // 查询类：读取数据
    | 'generate' // 生成类：AI 调用
    | 'mutate' // 修改类：更新数据
    | 'publish' // 发布类：对外发布
    | 'delete' // 删除类：不可逆操作
    | 'system'; // 系统类：配置变更

export interface TrustCheckResult {
    operation: string;
    category: OperationCategory;
    requiredLevel: TrustLevel;
    /** 当前操作是否需要用户确认 */
    needsConfirmation: boolean;
    /** 确认原因（needsConfirmation=true 时填充） */
    reason?: string;
}

export interface TrustConfig {
    /** 各操作类别对应的信任等级 */
    levels: Record<OperationCategory, TrustLevel>;
    /** 单个操作的重写配置（粒度更细） */
    overrides: Record<string, TrustLevel>;
}

const DEFAULT_CONFIG: TrustConfig = {
    levels: {
        query: 'auto',
        generate: 'auto',
        mutate: 'confirm',
        publish: 'confirm',
        delete: 'always',
        system: 'always',
    },
    overrides: {},
};

const VALID_LEVELS: readonly TrustLevel[] = ['auto', 'confirm', 'always'];

/** system_settings 表中 per-user 配置的 key 前缀 */
const SETTINGS_KEY_PREFIX = 'sprite_trust_config:';

/** 操作到类别的映射规则 */
const OPERATION_CATEGORY_MAP: Array<{ pattern: RegExp; category: OperationCategory }> = [
    { pattern: /^(query|search|get|list|read|fetch|统计|查询|查看)/i, category: 'query' },
    { pattern: /^(generate|create|write|compose|生成|创作|写)/i, category: 'generate' },
    { pattern: /^(update|modify|edit|rename|move|修改|更新|编辑)/i, category: 'mutate' },
    { pattern: /^(publish|upload|post|send|发布|上传)/i, category: 'publish' },
    { pattern: /^(delete|remove|drop|purge|删除|清空)/i, category: 'delete' },
    { pattern: /^(config|setting|system|env|配置|系统)/i, category: 'system' },
];

@Injectable()
export class TrustService {
    private readonly logger = new Logger(TrustService.name);
    /** 全局基线：环境变量注入的管理员默认覆盖（对所有用户的默认值生效） */
    private readonly baseline: TrustConfig;
    /** per-user 读缓存（写入时同步失效/更新；多实例部署以 DB 为准） */
    private readonly cache = new Map<string, TrustConfig>();

    constructor(
        private readonly configService: ConfigService,
        @InjectRepository(SystemSettingEntity)
        private readonly settingsRepo: Repository<SystemSettingEntity>,
    ) {
        // 从环境变量加载默认覆盖（格式: TRUST_OVERRIDE_publish=always）
        const overrides: Record<string, TrustLevel> = {};
        const envPrefix = 'TRUST_OVERRIDE_';
        for (const [key, value] of Object.entries(process.env)) {
            if (key.startsWith(envPrefix) && value && VALID_LEVELS.includes(value as TrustLevel)) {
                const op = key.substring(envPrefix.length).toLowerCase();
                overrides[op] = value as TrustLevel;
            }
        }
        this.baseline = { levels: { ...DEFAULT_CONFIG.levels }, overrides };
    }

    /** 检查某用户执行操作所需的确认级别（per-user 配置） */
    async check(userId: string, operation: string): Promise<TrustCheckResult> {
        const config = await this.getConfig(userId);
        const category = this.categorize(operation);
        const requiredLevel = this.resolveLevel(config, operation, category);
        const needsConfirmation = requiredLevel !== 'auto';
        return {
            operation,
            category,
            requiredLevel,
            needsConfirmation,
            reason: needsConfirmation
                ? `操作类别「${category}」需要 ${requiredLevel === 'always' ? '明确确认' : '简短确认'}`
                : undefined,
        };
    }

    /** 获取指定用户的信任等级配置（不存在时回退全局基线并缓存） */
    async getConfig(userId: string): Promise<TrustConfig> {
        if (!userId) return this.clone(this.baseline);
        const cached = this.cache.get(userId);
        if (cached) return this.clone(cached);
        try {
            const row = await this.settingsRepo.findOne({
                where: { key: SETTINGS_KEY_PREFIX + userId },
            });
            const config = row ? this.parseConfig(row.value) : this.clone(this.baseline);
            this.cache.set(userId, config);
            return this.clone(config);
        } catch (error) {
            // 持久化设施不可用时回退基线（fail-closed 到默认档位），不阻断对话链路
            this.logger.warn(`读取信任配置失败，回退默认: ${(error as Error).message}`);
            return this.clone(this.baseline);
        }
    }

    /**
     * 更新指定用户的信任等级配置（仅影响该用户自身，持久化到 system_settings）
     * 取值白名单校验：levels 键限定 OperationCategory，值限定三档 TrustLevel。
     */
    async updateConfig(
        userId: string,
        updates: {
            levels?: Partial<Record<OperationCategory, TrustLevel>>;
            overrides?: Record<string, TrustLevel>;
        },
    ): Promise<TrustConfig> {
        if (!userId) throw new BadRequestException('缺少用户身份');
        const current = await this.getConfig(userId);

        const nextLevels = { ...current.levels };
        if (updates.levels) {
            for (const [category, level] of Object.entries(updates.levels)) {
                if (!(category in DEFAULT_CONFIG.levels)) {
                    throw new BadRequestException(`未知的操作类别: ${category}`);
                }
                if (!VALID_LEVELS.includes(level as TrustLevel)) {
                    throw new BadRequestException(`非法的信任等级: ${level}`);
                }
                nextLevels[category as OperationCategory] = level as TrustLevel;
            }
        }

        const nextOverrides = { ...current.overrides };
        if (updates.overrides) {
            for (const [op, level] of Object.entries(updates.overrides)) {
                if (!VALID_LEVELS.includes(level as TrustLevel)) {
                    throw new BadRequestException(`非法的信任等级: ${String(level)}`);
                }
                nextOverrides[op.toLowerCase()] = level as TrustLevel;
            }
        }

        const next: TrustConfig = { levels: nextLevels, overrides: nextOverrides };
        try {
            await this.settingsRepo.upsert(
                {
                    key: SETTINGS_KEY_PREFIX + userId,
                    value: JSON.stringify(next),
                    description: '智能助手 per-user 信任等级配置',
                },
                ['key'],
            );
        } catch (error) {
            this.logger.error(`持久化信任配置失败: ${(error as Error).message}`);
            throw error;
        }
        this.cache.set(userId, next);
        this.logger.log(`信任等级配置已更新（userId=${userId}）`);
        return this.clone(next);
    }

    private parseConfig(raw: string): TrustConfig {
        try {
            const parsed = JSON.parse(raw) as Partial<TrustConfig>;
            const levels = { ...DEFAULT_CONFIG.levels };
            if (parsed.levels) {
                for (const [category, level] of Object.entries(parsed.levels)) {
                    if (category in levels && VALID_LEVELS.includes(level as TrustLevel)) {
                        levels[category as OperationCategory] = level as TrustLevel;
                    }
                }
            }
            const overrides: Record<string, TrustLevel> = {};
            if (parsed.overrides) {
                for (const [op, level] of Object.entries(parsed.overrides)) {
                    if (VALID_LEVELS.includes(level as TrustLevel)) {
                        overrides[op] = level as TrustLevel;
                    }
                }
            }
            return { levels, overrides };
        } catch {
            return this.clone(this.baseline);
        }
    }

    private clone(config: TrustConfig): TrustConfig {
        return {
            levels: { ...config.levels },
            overrides: { ...config.overrides },
        };
    }

    private categorize(operation: string): OperationCategory {
        for (const { pattern, category } of OPERATION_CATEGORY_MAP) {
            if (pattern.test(operation)) return category;
        }
        // 默认归为 system（最保守）
        return 'system';
    }

    private resolveLevel(
        config: TrustConfig,
        operation: string,
        category: OperationCategory,
    ): TrustLevel {
        // 优先级：操作级 override > 类别级默认 > 全局基线类别默认
        return (
            config.overrides[operation.toLowerCase()] ||
            config.levels[category] ||
            this.baseline.levels[category]
        );
    }
}
