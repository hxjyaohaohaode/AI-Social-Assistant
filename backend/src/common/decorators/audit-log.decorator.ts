import { SetMetadata } from '@nestjs/common';
import type { AuditAction } from '../entities/audit-log.entity';

/**
 * 审计日志装饰器元数据键。
 * 用于在路由处理器上标记需要审计的操作类型与实体类型。
 */
export const AUDIT_LOG_KEY = 'audit_log_metadata';

/** AuditLog 装饰器元数据结构 */
export interface AuditLogMetadata {
    /** 操作类型（如 content.create, review.approve） */
    action: AuditAction;
    /** 实体类型（如 content, asset, review） */
    entityType: string;
    /**
     * 是否记录变更前数据 — 需要在 Service 层主动注入
     * 设计意图：装饰器仅声明意图，实际数据采集由拦截器协调 Service 完成
     */
    captureBefore?: boolean;
}

/**
 * 审计日志装饰器 — 标记接口需要审计。
 *
 * 设计意图：
 *   1. 与 common/interceptors/audit-log.interceptor.ts 配合
 *   2. 显式声明 action 与 entityType，覆盖拦截器从 URL 推断的默认值
 *   3. 标记的接口会被拦截器自动记录审计日志（操作类型/实体/变更前后数据/IP/UA）
 *   4. 未标记的接口按默认逻辑（CUD 方法自动记录）处理
 *
 * 用法示例：
 *   @AuditLog('create', 'content')
 *   @AuditLog('approve', 'review')
 *   @AuditLog('publish', 'content', { captureBefore: true })
 *
 * 信息时效：截至 2026-07-19
 */
export const AuditLog = (
    action: AuditAction,
    entityType: string,
    options?: { captureBefore?: boolean },
) =>
    SetMetadata(AUDIT_LOG_KEY, {
        action,
        entityType,
        captureBefore: options?.captureBefore ?? false,
    } satisfies AuditLogMetadata);
