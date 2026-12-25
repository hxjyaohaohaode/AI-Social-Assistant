/**
 * 数据导出模块通用类型定义。
 *
 * 设计意图：
 *   1. 统一所有导出接口的过滤器类型，便于 Controller 入参校验
 *   2. ExportFormat 区分 csv 与 xlsx，决定响应 Content-Type
 *   3. ExportResult 统一返回 Buffer + 文件名 + MIME，便于 Controller 设置响应头
 *
 * 信息时效：截至 2026-07-18
 */

export type ExportFormat = 'csv' | 'xlsx';

export interface ExportFilters {
    /** 起始日期（ISO 8601） */
    startDate?: string;
    /** 结束日期（ISO 8601） */
    endDate?: string;
    /** 平台过滤（douyin/xiaohongshu/wechat_channel） */
    platform?: string;
    /** 单账号过滤 */
    accountId?: string;
    /** 单内容过滤 */
    contentId?: string;
    /** 用户过滤（用于多租户隔离） */
    userId?: string;
    /** 关键词（标题模糊匹配） */
    keyword?: string;
    /** 状态过滤 */
    status?: string;
    /** 导出格式 */
    format?: ExportFormat;
    /** 限制导出条数（避免大数据 OOM） */
    limit?: number;
}

export interface ExportField<T = object> {
    key: keyof T;
    label: string;
}

export interface ExportResult {
    /** 文件内容 Buffer */
    buffer: Buffer;
    /** 文件名（不含扩展名） */
    filename: string;
    /** MIME 类型 */
    mimeType: string;
    /** 文件扩展名 */
    extension: string;
}

export const MIME_TYPES: Record<ExportFormat, string> = {
    csv: 'text/csv; charset=utf-8',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export const EXTENSIONS: Record<ExportFormat, string> = {
    csv: 'csv',
    xlsx: 'xlsx',
};
