import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DeepPartial } from 'typeorm';
import { AuditLogEntity, AuditAction } from '../entities/audit-log.entity';

/** 审计日志查询过滤器 */
export interface AuditQueryFilters {
    userId?: string;
    action?: AuditAction;
    entityType?: string;
    entityId?: string;
    startDate?: Date;
    endDate?: Date;
    keyword?: string;
    page?: number;
    pageSize?: number;
}

/** 导出结果 */
export interface AuditExportResult {
    content: string;
    contentType: string;
    filename: string;
}

/**
 * 审计日志服务
 *
 * 设计意图：
 *   1. 持久化用户操作（CUD + 发布/审批/导入导出/登录登出）到 audit_log 表
 *   2. 异步写入为主（不阻塞主请求），关键场景可用 recordSync 同步写入
 *   3. 多维查询：按用户/实体/操作类型/时间范围/关键词筛选，支持分页
 *   4. CSV/JSON 导出便于合规审计与离线分析
 *   5. 失败时仅记录错误日志，不影响主业务流程
 *
 * 信息时效：截至 2026-07-19
 */
@Injectable()
export class AuditLogService {
    private readonly logger = new Logger(AuditLogService.name);

    constructor(
        @InjectRepository(AuditLogEntity)
        private readonly auditRepo: Repository<AuditLogEntity>,
    ) { }

    /** 异步记录审计日志（不阻塞主流程，失败仅记日志） */
    async record(params: {
        userId: string;
        action: AuditAction;
        entityType: string;
        entityId: string;
        beforeData?: Record<string, unknown> | null;
        afterData?: Record<string, unknown> | null;
        ip?: string | null;
        userAgent?: string | null;
    }): Promise<void> {
        try {
            const entity = this.auditRepo.create({
                userId: params.userId,
                action: params.action,
                entityType: params.entityType,
                entityId: params.entityId,
                beforeData: params.beforeData ?? undefined,
                afterData: params.afterData ?? undefined,
                ip: params.ip ?? undefined,
                userAgent: params.userAgent ?? undefined,
            });
            await this.auditRepo.save(entity);
        } catch (error) {
            this.logger.error(
                `审计日志写入失败：action=${params.action}, entity=${params.entityType}/${params.entityId}, error=${(error as Error).message}`,
            );
        }
    }

    /** 同步记录审计日志（阻塞主流程，失败抛出） */
    async recordSync(params: {
        userId: string; action: AuditAction; entityType: string; entityId: string;
        beforeData?: Record<string, unknown> | null; afterData?: Record<string, unknown> | null;
        ip?: string | null; userAgent?: string | null;
    }): Promise<AuditLogEntity> {
        const entityData: DeepPartial<AuditLogEntity> = {
            userId: params.userId, action: params.action, entityType: params.entityType, entityId: params.entityId,
            beforeData: params.beforeData ?? undefined, afterData: params.afterData ?? undefined,
            ip: params.ip ?? undefined, userAgent: params.userAgent ?? undefined,
        };
        return this.auditRepo.save(this.auditRepo.create(entityData));
    }

    /** 任务规格 log 方法别名 */
    async log(params: {
        action: AuditAction; entityType: string; entityId: string; userId: string;
        beforeData?: Record<string, unknown> | null; afterData?: Record<string, unknown> | null;
        ip?: string | null; userAgent?: string | null;
    }): Promise<void> {
        return this.record(params);
    }

    /** 通用查询审计日志 — 支持多维筛选与分页 */
    async query(filters: AuditQueryFilters): Promise<{ items: AuditLogEntity[]; total: number }> {
        const page = Math.max(1, filters.page ?? 1);
        const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
        const qb = this.auditRepo.createQueryBuilder('audit');

        if (filters.userId) qb.andWhere('audit.userId = :userId', { userId: filters.userId });
        if (filters.action) qb.andWhere('audit.action = :action', { action: filters.action });
        if (filters.entityType) qb.andWhere('audit.entityType = :entityType', { entityType: filters.entityType });
        if (filters.entityId) qb.andWhere('audit.entityId = :entityId', { entityId: filters.entityId });
        if (filters.startDate) qb.andWhere('audit.createdAt >= :startDate', { startDate: filters.startDate });
        if (filters.endDate) qb.andWhere('audit.createdAt <= :endDate', { endDate: filters.endDate });
        if (filters.keyword) {
            qb.andWhere('(audit.entityType LIKE :kw OR audit.entityId LIKE :kw OR audit.userAgent LIKE :kw)', {
                kw: `%${filters.keyword}%`,
            });
        }

        qb.orderBy('audit.createdAt', 'DESC').skip((page - 1) * pageSize).take(pageSize);
        const [items, total] = await qb.getManyAndCount();
        return { items, total };
    }

    /** 导出审计日志 — 支持 CSV / JSON 两种格式，最多 10000 条避免内存爆炸 */
    async export(filters: AuditQueryFilters, format: 'csv' | 'json' = 'csv'): Promise<AuditExportResult> {
        const { items } = await this.query({ ...filters, page: 1, pageSize: 10000 });
        const timestamp = new Date().toISOString().slice(0, 19).replace(/[:-]/g, '').replace('T', '_');

        if (format === 'json') {
            return {
                content: JSON.stringify(items, null, 2),
                contentType: 'application/json; charset=utf-8',
                filename: `audit-logs-${timestamp}.json`,
            };
        }

        // CSV 格式：RFC 4180 兼容转义 + 公式注入防护（P2）
        const headers = ['id', 'createdAt', 'userId', 'action', 'entityType', 'entityId', 'ip', 'userAgent'];
        const escapeCsv = (val: unknown): string => {
            let s = val === null || val === undefined ? '' : String(val);
            // 公式注入防护：以 = + - @ \t 开头的值前置单引号，防止 Excel 当公式执行
            if (s.length > 0 && /^[=+\-@\t]/.test(s)) {
                s = `'${s}`;
            }
            return `"${s.replace(/"/g, '""')}"`;
        };
        const rows = items.map((item) =>
            [item.id, item.createdAt.toISOString(), item.userId, item.action, item.entityType, item.entityId, item.ip ?? '', item.userAgent ?? '']
                .map(escapeCsv).join(','),
        );
        const csv = [headers.map(escapeCsv).join(','), ...rows].join('\n');
        return {
            content: '\ufeff' + csv,
            contentType: 'text/csv; charset=utf-8',
            filename: `audit-logs-${timestamp}.csv`,
        };
    }

    /** 查询某实体的所有变更历史 */
    async getEntityHistory(
        entityType: string, entityId: string, options?: { page?: number; pageSize?: number },
    ): Promise<{ items: AuditLogEntity[]; total: number }> {
        return this.query({ entityType, entityId, ...options });
    }

    /** 查询某用户的操作历史 */
    async getUserActions(
        userId: string, dateRange?: { startDate?: Date; endDate?: Date },
        options?: { action?: AuditAction; page?: number; pageSize?: number },
    ): Promise<{ items: AuditLogEntity[]; total: number }> {
        return this.query({
            userId, startDate: dateRange?.startDate, endDate: dateRange?.endDate,
            action: options?.action, page: options?.page, pageSize: options?.pageSize,
        });
    }

    /** 按用户查询（旧接口，保留向后兼容） */
    async findByUser(
        userId: string,
        options?: { action?: AuditAction; startDate?: Date; endDate?: Date; page?: number; pageSize?: number },
    ): Promise<{ items: AuditLogEntity[]; total: number }> {
        return this.query({
            userId, action: options?.action, startDate: options?.startDate, endDate: options?.endDate,
            page: options?.page, pageSize: options?.pageSize,
        });
    }

    /** 按实体查询变更历史（旧接口，保留向后兼容） */
    async findByEntity(
        entityType: string, entityId: string, options?: { page?: number; pageSize?: number },
    ): Promise<{ items: AuditLogEntity[]; total: number }> {
        return this.getEntityHistory(entityType, entityId, options);
    }

    /** 根据 HTTP 方法和 URL 推断审计 action 类型 */
    static inferAction(method: string, url: string): AuditAction | null {
        const m = method.toUpperCase();
        if (m === 'POST') {
            if (url.includes('/login')) return 'login';
            if (url.includes('/logout')) return 'logout';
            if (url.includes('/publish') || url.includes('/release')) return 'publish';
            if (url.includes('/import')) return 'import';
            return 'create';
        }
        if (m === 'PUT' || m === 'PATCH') {
            if (url.includes('/approve')) return 'approve';
            if (url.includes('/reject')) return 'reject';
            return 'update';
        }
        if (m === 'DELETE') return 'delete';
        if (url.includes('/export')) return 'export';
        return null;
    }

    /** 从 URL 中提取实体类型与 ID */
    static extractEntityFromUrl(url: string): { entityType: string; entityId: string } {
        const path = url.split('?')[0];
        const cleanPath = path.replace(/^\/api\//, '');
        const segments = cleanPath.split('/').filter(Boolean);
        const idPattern = /^[a-f0-9-]{8,36}$|^\d+$/i;
        let entityId = 'unknown';
        let entityType = segments[0] || 'unknown';
        for (let i = 0; i < segments.length - 1; i++) {
            if (idPattern.test(segments[i + 1])) {
                entityType = segments[i];
                entityId = segments[i + 1];
                break;
            }
        }
        return { entityType, entityId };
    }
}
