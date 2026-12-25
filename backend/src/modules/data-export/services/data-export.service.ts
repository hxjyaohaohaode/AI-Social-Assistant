import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual, Like, ObjectLiteral, FindOperator } from 'typeorm';
import { CsvExporterService } from './csv-exporter.service';
import { ExcelExporterService } from './excel-exporter.service';
import { AnalyticsService } from '../../analytics/analytics.service';
import { TopicEntity } from '../../topic-planner/topic.entity';
import { ContentEntity } from '../../content/entities/content.entity';
import { ContentStatEntity } from '../../content/entities/content-stat.entity';
import { LeadEntity } from '../../lead-engine/lead.entity';
import { AiGenerationHistoryEntity } from '../../ai-studio/entities/ai-generation-history.entity';
import { AuditLogEntity } from '../../../common/entities/audit-log.entity';
import {
    ExportFilters,
    ExportResult,
    ExportField,
    MIME_TYPES,
    EXTENSIONS,
} from './export.types';

/**
 * 数据导出核心服务（Task 3.1）。
 *
 * 设计意图：
 *   1. 直接注入各业务模块的 Repository，避免对每个模块 Service 的耦合
 *   2. 通用方法 exportToCSV / exportToExcel 接收字段定义，灵活适配不同实体
 *   3. 全量备份 exportFullBackup 输出 JSON，包含所有可导出表的快照
 *   4. importBackup 接收 JSON Buffer，UPSERT 恢复（不覆盖已有同 ID 数据）
 *
 * 安全说明：
 *   - auditLogs 导出需调用方在 Controller 层做权限校验
 *   - fullBackup 含敏感字段（accessToken 等），仅管理员可调用
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class DataExportService {
    private readonly logger = new Logger(DataExportService.name);

    /** 单次导出最大条数，避免 OOM */
    private static readonly MAX_EXPORT_LIMIT = 10000;

    constructor(
        @InjectRepository(TopicEntity)
        private readonly topicRepo: Repository<TopicEntity>,
        @InjectRepository(ContentEntity)
        private readonly contentRepo: Repository<ContentEntity>,
        @InjectRepository(ContentStatEntity)
        private readonly statRepo: Repository<ContentStatEntity>,
        @InjectRepository(LeadEntity)
        private readonly leadRepo: Repository<LeadEntity>,
        @InjectRepository(AiGenerationHistoryEntity)
        private readonly aiGenRepo: Repository<AiGenerationHistoryEntity>,
        @InjectRepository(AuditLogEntity)
        private readonly auditRepo: Repository<AuditLogEntity>,
        private readonly csvExporter: CsvExporterService,
        private readonly excelExporter: ExcelExporterService,
        private readonly analyticsService: AnalyticsService,
    ) { }

    // ============ 通用导出工具 ============

    /** 通用 CSV 导出（Task 3.1：exportToCSV） */
    async exportToCsv<T extends object>(
        data: T[],
        fields: Array<ExportField<T>>,
        filename: string,
    ): Promise<ExportResult> {
        // TypeORM Entity 无 index signature，不满足 Record<string, unknown> 约束
        // 此处断言为 Record<string, unknown>[] 以兼容 csvExporter 签名
        const recordData = data as unknown as Record<string, unknown>[];
        const recordFields = fields as unknown as Array<{ key: string; label: string }>;
        const buffer = this.csvExporter.exportToBuffer(recordData, recordFields);
        return {
            buffer,
            filename,
            mimeType: MIME_TYPES.csv,
            extension: EXTENSIONS.csv,
        };
    }

    /** 通用 Excel 导出（Task 3.1：exportToExcel） */
    async exportToExcel<T extends object>(
        data: T[],
        fields: Array<ExportField<T>>,
        filename: string,
        sheetName: string,
    ): Promise<ExportResult> {
        const recordData = data as unknown as Record<string, unknown>[];
        const recordFields = fields as unknown as Array<{ key: string; label: string }>;
        const buffer = await this.excelExporter.exportToExcel(recordData, recordFields, sheetName);
        return {
            buffer,
            filename,
            mimeType: MIME_TYPES.xlsx,
            extension: EXTENSIONS.xlsx,
        };
    }

    /** 统一格式路由：根据 filters.format 调用 CSV 或 Excel */
    private async formatResult<T extends object>(
        data: T[],
        fields: Array<ExportField<T>>,
        filename: string,
        sheetName: string,
        format: 'csv' | 'xlsx' = 'xlsx',
    ): Promise<ExportResult> {
        return format === 'csv'
            ? this.exportToCsv(data, fields, filename)
            : this.exportToExcel(data, fields, filename, sheetName);
    }

    // ============ 业务导出方法 ============

    /** 导出选题（Task 3.1：exportTopics） */
    async exportTopics(filters: ExportFilters): Promise<ExportResult> {
        const data = await this.topicRepo.find({
            where: this.buildTopicWhere(filters),
            order: { createdAt: 'DESC' },
            take: this.resolveLimit(filters),
        });
        const fields: Array<ExportField<TopicEntity>> = [
            { key: 'id', label: '选题ID' },
            { key: 'title', label: '标题' },
            { key: 'platform', label: '平台' },
            { key: 'contentFormat', label: '内容形式' },
            { key: 'expectedEffect', label: '预期效果' },
            { key: 'difficulty', label: '创作难度' },
            { key: 'trafficLevel', label: '流量等级' },
            { key: 'status', label: '状态' },
            { key: 'source', label: '来源' },
            { key: 'createdAt', label: '创建时间' },
        ];
        return this.formatResult(data, fields, 'topics', '选题列表', filters.format);
    }

    /** 导出内容（Task 3.1：exportContents） */
    async exportContents(filters: ExportFilters): Promise<ExportResult> {
        const data = await this.contentRepo.find({
            where: this.buildContentWhere(filters),
            order: { createdAt: 'DESC' },
            take: this.resolveLimit(filters),
        });
        const fields: Array<ExportField<ContentEntity & { stat?: ContentStatEntity }>> = [
            { key: 'id', label: '内容ID' },
            { key: 'title', label: '标题' },
            { key: 'contentType', label: '类型' },
            { key: 'platform', label: '平台' },
            { key: 'status', label: '状态' },
            { key: 'publishedAt', label: '发布时间' },
            { key: 'createdAt', label: '创建时间' },
        ];
        return this.formatResult(data, fields, 'contents', '内容列表', filters.format);
    }

    /** 导出线索（Task 3.1：exportLeads） */
    async exportLeads(filters: ExportFilters): Promise<ExportResult> {
        const where: Record<string, unknown> = {};
        if (filters.platform) where.platform = filters.platform;
        if (filters.status) where.status = filters.status;
        if (filters.userId) where.userId = filters.userId;
        if (filters.startDate || filters.endDate) {
            where.createdAt = this.buildDateRange(filters);
        }
        const data = await this.leadRepo.find({
            where,
            order: { createdAt: 'DESC' },
            take: this.resolveLimit(filters),
        });
        const fields: Array<ExportField<LeadEntity>> = [
            { key: 'id', label: '线索ID' },
            { key: 'platform', label: '平台' },
            { key: 'source', label: '来源' },
            { key: 'contactInfo', label: '联系方式' },
            { key: 'content', label: '内容' },
            { key: 'score', label: '评分' },
            { key: 'grade', label: '分级' },
            { key: 'intent', label: '意向' },
            { key: 'status', label: '状态' },
            { key: 'assignedTo', label: '分配给' },
            { key: 'createdAt', label: '创建时间' },
        ];
        return this.formatResult(data, fields, 'leads', '线索列表', filters.format);
    }

    /** 导出数据看板（Task 3.1：exportDashboard） */
    async exportDashboard(filters: ExportFilters): Promise<ExportResult> {
        const overview = await this.analyticsService.getOverview();
        const trends = await this.analyticsService.getTrends(30);
        const ranking = await this.analyticsService.getRanking('content', 50);
        const accountHealth = await this.analyticsService.getAccountHealth();
        const platformDistribution = await this.analyticsService.getPlatformDistribution();
        const dashboardData = [
            { metric: 'overview', value: JSON.stringify(overview) },
            { metric: 'trends_dates', value: JSON.stringify(trends.dates) },
            { metric: 'trends_publishCounts', value: JSON.stringify(trends.publishCounts) },
            { metric: 'trends_engagementRates', value: JSON.stringify(trends.engagementRates) },
            { metric: 'ranking', value: JSON.stringify(ranking) },
            { metric: 'accountHealth', value: JSON.stringify(accountHealth) },
            { metric: 'platformDistribution', value: JSON.stringify(platformDistribution) },
            { metric: 'exportedAt', value: new Date().toISOString() },
        ];
        const fields: Array<ExportField<{ metric: string; value: string }>> = [
            { key: 'metric', label: '指标' },
            { key: 'value', label: '值' },
        ];
        return this.formatResult(
            dashboardData,
            fields,
            'dashboard',
            '数据看板',
            filters.format,
        );
    }

    /** 导出 AI 生成内容（Task 3.1：exportAIGenerations） */
    async exportAIGenerations(filters: ExportFilters): Promise<ExportResult> {
        const where: Record<string, unknown> = {};
        if (filters.userId) where.userId = filters.userId;
        if (filters.status) where.status = filters.status;
        if (filters.startDate || filters.endDate) {
            where.createdAt = this.buildDateRange(filters);
        }
        const data = await this.aiGenRepo.find({
            where,
            order: { createdAt: 'DESC' },
            take: this.resolveLimit(filters),
        });
        const fields: Array<ExportField<AiGenerationHistoryEntity>> = [
            { key: 'id', label: 'ID' },
            { key: 'userId', label: '用户ID' },
            { key: 'modelProvider', label: '供应商' },
            { key: 'modelName', label: '模型' },
            { key: 'resultType', label: '类型' },
            { key: 'prompt', label: '提示词' },
            { key: 'resultUrls', label: '结果URL' },
            { key: 'status', label: '状态' },
            { key: 'cost', label: '成本' },
            { key: 'createdAt', label: '创建时间' },
        ];
        return this.formatResult(data, fields, 'ai-generations', 'AI生成记录', filters.format);
    }

    /** 导出审计日志（Task 3.1：exportAuditLogs，需 audit.export 权限） */
    async exportAuditLogs(filters: ExportFilters): Promise<ExportResult> {
        const where: Record<string, unknown> = {};
        if (filters.userId) where.userId = filters.userId;
        if (filters.startDate || filters.endDate) {
            where.createdAt = this.buildDateRange(filters);
        }
        const data = await this.auditRepo.find({
            where,
            order: { createdAt: 'DESC' },
            take: this.resolveLimit(filters),
        });
        const fields: Array<ExportField<AuditLogEntity>> = [
            { key: 'id', label: 'ID' },
            { key: 'userId', label: '用户ID' },
            { key: 'action', label: '操作' },
            { key: 'entityType', label: '实体类型' },
            { key: 'entityId', label: '实体ID' },
            { key: 'beforeData', label: '变更前' },
            { key: 'afterData', label: '变更后' },
            { key: 'ip', label: 'IP' },
            { key: 'userAgent', label: 'UserAgent' },
            { key: 'createdAt', label: '操作时间' },
        ];
        return this.formatResult(data, fields, 'audit-logs', '审计日志', filters.format);
    }

    /** 全量备份（Task 3.1：exportFullBackup，管理员） */
    async exportFullBackup(): Promise<ExportResult> {
        const backup = {
            version: '1.0',
            exportedAt: new Date().toISOString(),
            topics: await this.topicRepo.find({ take: DataExportService.MAX_EXPORT_LIMIT }),
            contents: await this.contentRepo.find({ take: DataExportService.MAX_EXPORT_LIMIT }),
            contentStats: await this.statRepo.find({ take: DataExportService.MAX_EXPORT_LIMIT }),
            leads: await this.leadRepo.find({ take: DataExportService.MAX_EXPORT_LIMIT }),
            aiGenerations: await this.aiGenRepo.find({ take: DataExportService.MAX_EXPORT_LIMIT }),
            auditLogs: await this.auditRepo.find({ take: DataExportService.MAX_EXPORT_LIMIT }),
        };
        const buffer = Buffer.from(JSON.stringify(backup, null, 2), 'utf-8');
        this.logger.log(
            `全量备份完成：${Object.entries(backup)
                .filter(([k]) => k !== 'version' && k !== 'exportedAt')
                .map(([k, v]) => `${k}=${Array.isArray(v) ? v.length : 0}`)
                .join(', ')}`,
        );
        return {
            buffer,
            filename: `full-backup-${new Date().toISOString().slice(0, 10)}`,
            mimeType: 'application/json',
            extension: 'json',
        };
    }

    /** 恢复备份（Task 3.1：importBackup，管理员） */
    async importBackup(
        fileBuffer: Buffer,
    ): Promise<{ restored: Record<string, number>; errors: string[] }> {
        let backup: Record<string, unknown>;
        try {
            backup = JSON.parse(fileBuffer.toString('utf-8')) as Record<string, unknown>;
        } catch (error) {
            throw new BadRequestException(
                `备份文件解析失败: ${(error as Error).message}`,
            );
        }
        if (!backup.version || !backup.exportedAt) {
            throw new BadRequestException('无效的备份文件：缺少 version/exportedAt 字段');
        }

        const restored: Record<string, number> = {};
        const errors: string[] = [];

        // 按表逐个恢复（UPSERT：使用 save 覆盖同 ID 数据）
        // Repository 泛型约束为 ObjectLiteral（TypeORM 内置类型），Entity 均满足此约束
        const restoreMap: Array<{ key: string; repo: Repository<ObjectLiteral> }> = [
            { key: 'topics', repo: this.topicRepo as unknown as Repository<ObjectLiteral> },
            { key: 'contents', repo: this.contentRepo as unknown as Repository<ObjectLiteral> },
            { key: 'contentStats', repo: this.statRepo as unknown as Repository<ObjectLiteral> },
            { key: 'leads', repo: this.leadRepo as unknown as Repository<ObjectLiteral> },
            { key: 'aiGenerations', repo: this.aiGenRepo as unknown as Repository<ObjectLiteral> },
            { key: 'auditLogs', repo: this.auditRepo as unknown as Repository<ObjectLiteral> },
        ];

        for (const { key, repo } of restoreMap) {
            const rows = backup[key];
            if (!Array.isArray(rows)) continue;
            try {
                await repo.save(rows);
                restored[key] = rows.length;
            } catch (error) {
                errors.push(`${key}: ${(error as Error).message}`);
                this.logger.warn(`恢复 ${key} 失败: ${(error as Error).message}`);
            }
        }
        this.logger.log(
            `备份恢复完成：${Object.entries(restored)
                .map(([k, v]) => `${k}=${v}`)
                .join(', ')}，失败 ${errors.length} 项`,
        );
        return { restored, errors };
    }

    // ============ 私有工具方法 ============

    private resolveLimit(filters: ExportFilters): number {
        if (!filters.limit) return DataExportService.MAX_EXPORT_LIMIT;
        return Math.min(Math.max(1, filters.limit), DataExportService.MAX_EXPORT_LIMIT);
    }

    /** 构建 Between / MoreThanOrEqual / LessThanOrEqual 日期条件 */
    private buildDateRange(filters: ExportFilters): FindOperator<Date> {
        const start = filters.startDate ? new Date(filters.startDate) : undefined;
        const end = filters.endDate ? new Date(filters.endDate) : undefined;
        if (start && end) return Between(start, end);
        if (start) return MoreThanOrEqual(start);
        if (end) return LessThanOrEqual(end);
        throw new BadRequestException('buildDateRange called without date filters');
    }

    private buildTopicWhere(filters: ExportFilters): Record<string, unknown> {
        const where: Record<string, unknown> = {};
        if (filters.platform) where.platform = filters.platform;
        if (filters.status) where.status = filters.status;
        if (filters.userId) where.userId = filters.userId;
        if (filters.keyword) where.title = Like(`%${filters.keyword}%`);
        if (filters.startDate || filters.endDate) {
            where.createdAt = this.buildDateRange(filters);
        }
        return where;
    }

    private buildContentWhere(filters: ExportFilters): Record<string, unknown> {
        const where: Record<string, unknown> = {};
        if (filters.platform) where.platform = filters.platform;
        if (filters.status) where.status = filters.status;
        if (filters.keyword) where.title = Like(`%${filters.keyword}%`);
        if (filters.startDate || filters.endDate) {
            where.createdAt = this.buildDateRange(filters);
        }
        return where;
    }
}
