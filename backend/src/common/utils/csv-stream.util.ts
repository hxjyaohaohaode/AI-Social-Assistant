import type { Response } from 'express';

/**
 * CSV 流式导出工具（Task 2.2）
 *
 * 设计意图：
 * 1. 全部新增导出端点统一走本工具（任务约束：CSV 流式、禁止新增依赖）
 * 2. 流式写入：逐行 res.write，不在内存拼整表（大结果集友好）
 * 3. RFC 4180 转义：含逗号/引号/换行的字段以双引号包裹并转义内部引号
 * 4. UTF-8 BOM 前缀：保证 Excel 直接打开中文不乱码（BOM 仅用于 CSV 载荷，
 *    与 N-01 的"源码文件无 BOM"检查互不影响）
 *
 * 信息时效：截至 2026-08-14
 */

/**
 * CSV 公式注入防护（P2）：单元格以公式触发字符开头时前置单引号。
 * Excel/WPS/LibreOffice 会把以 = + - @ 或制表符开头的单元格当作公式/表达式执行，
 * 例如 "=HYPERLINK(...)" / "=CMD|' /C ..." 可造成远程命令执行或数据外泄。
 * 前置 `'` 使其按纯文本解析（Excel 惯例，单引号本身不显示）。
 */
const CSV_FORMULA_PREFIX_PATTERN = /^[=+\-@\t]/;

/** RFC 4180 字段转义 + 公式注入防护 */
export function escapeCsvField(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  if (str.length > 0 && CSV_FORMULA_PREFIX_PATTERN.test(str)) {
    return `'${str}`;
  }
  return str;
}

/** 将一行值转为 CSV 行（含换行符） */
export function toCsvRow(values: unknown[]): string {
  return values.map(escapeCsvField).join(',') + '\r\n';
}

/** 日期统一格式化（空值返回空串，避免 Invalid Date 类缺陷） */
export function formatCsvDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString();
}

/**
 * 流式写出 CSV：
 * 1. 写 BOM + 表头
 * 2. 逐行写出数据（rows 为已取出的分页/限量数据；超大导出由调用方限流保护）
 * 3. 结束响应
 */
export function streamCsvResponse(
  res: Response,
  filename: string,
  headers: string[],
  rows: unknown[][],
): void {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.write('\uFEFF');
  res.write(toCsvRow(headers));
  for (const row of rows) {
    res.write(toCsvRow(row));
  }
  res.end();
}