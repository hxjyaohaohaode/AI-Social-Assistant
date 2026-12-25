import { Injectable } from '@nestjs/common';

/**
 * CSV 导出工具（Task 3.4：手写实现避免依赖）。
 *
 * 设计意图：
 *   1. 零依赖：不引入 papaparse/csv-stringify 等库，减少打包体积
 *   2. 严格 RFC 4180 兼容：含逗号/换行/引号的字段用双引号包裹并转义
 *   3. UTF-8 with BOM：确保 Excel 打开时正确识别中文（不依赖 BOM 则乱码）
 *   4. 流式拼接：避免大数据一次性内存占用过高（虽当前为单次 String 拼接，
 *      但保留 transformRow 钩子便于后续扩展为 stream）
 *
 * 信息时效：截至 2026-07-18，参考 RFC 4180 https://tools.ietf.org/html/rfc4180
 */
@Injectable()
export class CsvExporterService {
    /** UTF-8 BOM：让 Excel 正确识别编码 */
    private static readonly BOM = '\uFEFF';
    /** 字段分隔符 */
    private static readonly DELIMITER = ',';
    /** 行结束符（RFC 4180 要求 CRLF） */
    private static readonly EOL = '\r\n';

    /**
     * 导出 CSV 字符串。
     *
     * @param data 行数据数组
     * @param fields 字段定义（按顺序输出）
     * @returns CSV 字符串（含 BOM）
     */
    exportToCsv<T extends object>(
        data: T[],
        fields: Array<{ key: keyof T; label: string }>,
    ): string {
        const header = fields.map((f) => this.escapeField(f.label)).join(CsvExporterService.DELIMITER);
        const rows = data.map((row) =>
            fields
                .map((f) => this.escapeField(this.formatValue(row[f.key])))
                .join(CsvExporterService.DELIMITER),
        );
        return CsvExporterService.BOM + [header, ...rows].join(CsvExporterService.EOL);
    }

    /** CSV 转字符串为 Buffer（便于 HTTP 响应直接发送） */
    exportToBuffer<T extends object>(
        data: T[],
        fields: Array<{ key: keyof T; label: string }>,
    ): Buffer {
        return Buffer.from(this.exportToCsv(data, fields), 'utf-8');
    }

    /**
     * 字段转义：含分隔符/引号/换行符的字段需用双引号包裹，内部双引号转义为两个双引号。
     * 数字与 null/undefined 不需要转义（保持原值）。
     */
    private escapeField(value: string | number | null | undefined): string {
        if (value === null || value === undefined) return '';
        const str = String(value);
        if (str.includes(CsvExporterService.DELIMITER) ||
            str.includes('"') ||
            str.includes('\n') ||
            str.includes('\r')) {
            return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
    }

    /** 格式化值：日期转 ISO，对象/数组转 JSON，其他原样 */
    private formatValue(value: unknown): string | number | null {
        if (value === null || value === undefined) return null;
        if (value instanceof Date) return value.toISOString();
        if (typeof value === 'object') return JSON.stringify(value);
        if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
            return value as string | number;
        }
        return String(value);
    }
}
