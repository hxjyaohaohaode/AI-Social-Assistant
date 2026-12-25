/**
 * 系统助手信任等级枚举
 *
 * 设计意图：
 *   1. 三级信任策略覆盖从"全自动"到"每步确认"的安全光谱
 *   2. FULL_TRUST 适用于低风险高频场景（如查询统计）
 *   3. PARTIAL_TRUST 平衡自动化与安全：查询自动 + 写操作需确认
 *   4. CONFIRM_EACH 适用于敏感操作（如删除、发布、付款）
 *
 * 安全策略：
 *   - 默认值 PARTIAL_TRUST：新用户首次启用助手时采用最稳妥的中档配置
 *   - 用户可在 settings 中调整全局信任等级
 *   - 单个操作可覆盖全局等级（confirmActions / autoExecuteActions）
 *
 * 信息时效：截至 2026-07-19
 */
export enum TrustLevel {
    /** 完全信任：所有操作自动执行，不询问用户 */
    FULL_TRUST = 'FULL_TRUST',

    /** 部分信任：查询类操作自动执行，写操作需用户确认 */
    PARTIAL_TRUST = 'PARTIAL_TRUST',

    /** 每次确认：所有操作（含查询）都需用户明确确认后才执行 */
    CONFIRM_EACH = 'CONFIRM_EACH',
}

/** 操作类别 — 用于 shouldConfirm 的默认判定逻辑 */
export type ActionType =
    | 'query' // 查询类：读取数据，无副作用
    | 'generate' // 生成类：调用 AI 模型，产生新内容
    | 'mutate' // 修改类：更新已有数据
    | 'publish' // 发布类：对外发布，不可撤回
    | 'delete' // 删除类：不可逆操作
    | 'system'; // 系统类：配置变更、API 密钥修改

/** 默认信任等级 */
export const DEFAULT_TRUST_LEVEL: TrustLevel = TrustLevel.PARTIAL_TRUST;

/**
 * 操作类别推断规则 — 基于操作名称前缀匹配。
 * 设计意图：在用户未配置单操作覆盖时，提供合理的默认判定。
 */
export const ACTION_CATEGORY_RULES: Array<{ pattern: RegExp; category: ActionType }> = [
    { pattern: /^(query|search|get|list|read|fetch|统计|查询|查看)/i, category: 'query' },
    { pattern: /^(generate|create|write|compose|生成|创作|写)/i, category: 'generate' },
    { pattern: /^(update|modify|edit|rename|move|修改|更新|编辑)/i, category: 'mutate' },
    { pattern: /^(publish|upload|post|send|发布|上传)/i, category: 'publish' },
    { pattern: /^(delete|remove|drop|purge|删除|清空)/i, category: 'delete' },
    { pattern: /^(config|setting|system|env|配置|系统)/i, category: 'system' },
];

/** 根据操作名称推断类别 */
export function inferActionCategory(actionType: string): ActionType {
    for (const rule of ACTION_CATEGORY_RULES) {
        if (rule.pattern.test(actionType)) {
            return rule.category;
        }
    }
    // 默认归为 system（最保守），确保未知操作走确认路径
    return 'system';
}
