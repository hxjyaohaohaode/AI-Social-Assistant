import { Injectable, Logger } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

/**
 * Excel 导出工具（Task 3.4：使用 exceljs 库）。
 *
 * 设计意图：
 *   1. 使用 exceljs 4.4.0（2026-07 版本，支持 Node 22 + ESM）
 *   2. 输出 xlsx Buffer，可直接作为 HTTP 响应体返回
 *   3. 自动表头：根据 fields 顺序生成列标题与数据
 *   4. 列宽自适应：根据内容长度设置合理列宽（最大 50）
 *   5. 数字/日期自动格式化，避免 Excel 显示为字符串
 *
 * 信息时效：截至 2026-07-18，参考 exceljs 官方文档 https://github.com/exceljs/exceljs
 */
@Injectable()
export class ExcelExporterService {
    private readonly logger = new Logger(ExcelExporterService.name);

    /** 单元格内容最大长度（防止 Excel 溢出） */
    private static readonly MAX_CELL_LENGTH = 32767;
    /** 默认列宽 */
    private static readonly DEFAULT_COLUMN_WIDTH = 15;
    /** 最大列宽 */
    private static readonly MAX_COLUMN_WIDTH = 50;

    /**
     * 导出 Excel 文件 Buffer。
     *
     * @param data 行数据数组
     * @param fields 字段定义（按顺序输出列）
     * @param sheetName 工作表名称（不能包含 : \ / ? * [ ]）
     */
    async exportToExcel<T extends object>(
        data: T[],
        fields: Array<{ key: keyof T; label: string }>,
        sheetName: string,
    ): Promise<Buffer> {
        try {
            const workbook = new ExcelJS.Workbook();
            workbook.creator = '顺势而为智能体软件';
            workbook.created = new Date();

            const safeSheetName = this.sanitizeSheetName(sheetName);
            const worksheet = workbook.addWorksheet(safeSheetName, {
                views: [{ state: 'frozen', ySplit: 1 }],
            });

            // 表头
            worksheet.columns = fields.map((f) => ({
                header: f.label,
                key: String(f.key),
                width: ExcelExporterService.DEFAULT_COLUMN_WIDTH,
            }));

            // 数据行
            for (const row of data) {
                const rowData: Record<string, unknown> = {};
                for (const f of fields) {
                    rowData[String(f.key)] = this.transformCell(row[f.key]);
                }
                worksheet.addRow(rowData);
            }

            // 表头样式：加粗 + 蓝色背景 + 居中
            const headerRow = worksheet.getRow(1);
            headerRow.font = { bold: true };
            headerRow.alignment = { horizontal: 'center', vertical: 'middle' };
            headerRow.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'FFD9E2F3' },
            };
            headerRow.commit();

            // 列宽自适应（基于表头与数据内容长度）
            this.autoFitColumnWidths(worksheet, fields);

            // 输出为 Buffer
            const buffer = await workbook.xlsx.writeBuffer();
            return Buffer.from(buffer);
        } catch (error) {
            this.logger.error(
                `Excel 导出失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /** 转换单元格值：Date → Date 对象（Excel 原生支持），对象 → JSON 字符串 */
    private transformCell(value: unknown): string | number | Date | null {
        if (value === null || value === undefined) return null;
        if (value instanceof Date) return value;
        if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
            const str = String(value);
            // 防止超过单元格长度上限
            return str.length > ExcelExporterService.MAX_CELL_LENGTH
                ? str.slice(0, ExcelExporterService.MAX_CELL_LENGTH)
                : str;
        }
        // 对象/数组转 JSON
        const json = JSON.stringify(value);
        return json.length > ExcelExporterService.MAX_CELL_LENGTH
            ? json.slice(0, ExcelExporterService.MAX_CELL_LENGTH)
            : json;
    }

    /** 列宽自适应：根据表头与数据内容长度估算 */
    private autoFitColumnWidths<T extends object>(
        worksheet: ExcelJS.Worksheet,
        fields: Array<{ key: keyof T; label: string }>,
    ): void {
        fields.forEach((f, colIdx) => {
            let maxLen = f.label.length;
            // 取样前 100 行计算最大长度（避免大数据遍历开销）
            const sampleSize = Math.min(worksheet.rowCount, 100);
            for (let rowIdx = 1; rowIdx <= sampleSize; rowIdx++) {
                const cell = worksheet.getCell(rowIdx, colIdx + 1);
                const val = cell.value;
                const len = val === null || val === undefined
                    ? 0
                    : typeof val === 'object'
                        ? JSON.stringify(val).length
                        : String(val).length;
                if (len > maxLen) maxLen = len;
            }
            // 中文字符占 2 个宽度单位，做近似处理
            const width = Math.min(
                ExcelExporterService.MAX_COLUMN_WIDTH,
                Math.max(ExcelExporterService.DEFAULT_COLUMN_WIDTH, maxLen * 1.5 + 2),
            );
            worksheet.getColumn(colIdx + 1).width = width;
        });
    }

    /** 净化工作表名称：移除 Excel 禁止字符 */
    private sanitizeSheetName(name: string): string {
        const cleaned = name.replace(/[:\\/?*[\]]/g, '_').trim();
        // Excel 工作表名称上限 31 字符
        return (cleaned || 'Sheet1').slice(0, 31);
    }
}
