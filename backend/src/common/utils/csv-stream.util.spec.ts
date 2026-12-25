import { escapeCsvField, toCsvRow, formatCsvDate, streamCsvResponse } from './csv-stream.util';

/**
 * Task 2.2：CSV 流式导出工具测试（RFC 4180 合规）
 */
describe('csv-stream.util（Task 2.2）', () => {
  it('含逗号/引号/换行的字段按 RFC 4180 转义', () => {
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvField('plain')).toBe('plain');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('toCsvRow 以逗号拼接并追加 CRLF', () => {
    expect(toCsvRow(['a', 'b,c'])).toBe('a,"b,c"' + String.fromCharCode(13, 10));
  });

  it('formatCsvDate：合法日期 ISO 化，非法/空值返回空串（防 Invalid Date 类缺陷）', () => {
    expect(formatCsvDate(new Date('2026-08-14T08:00:00Z'))).toBe('2026-08-14T08:00:00.000Z');
    expect(formatCsvDate('')).toBe('');
    expect(formatCsvDate(null)).toBe('');
    expect(formatCsvDate('not-a-date')).toBe('');
  });

  it('streamCsvResponse：设置响应头 + BOM + 表头 + 数据行 + end', () => {
    const res = {
      setHeader: jest.fn(),
      write: jest.fn(),
      end: jest.fn(),
    };
    streamCsvResponse(res as never, 'test.csv', ['ID', '名称'], [['1', ' hello,world '], ['2', 'x"y']]);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="test.csv"');
    expect(res.write).toHaveBeenNthCalledWith(1, '\uFEFF');
    expect(res.write).toHaveBeenNthCalledWith(2, 'ID,名称' + String.fromCharCode(13, 10));
    expect(res.write).toHaveBeenNthCalledWith(3, '1," hello,world "' + String.fromCharCode(13, 10));
    expect(res.write).toHaveBeenNthCalledWith(4, '2,"x""y"' + String.fromCharCode(13, 10));
    expect(res.end).toHaveBeenCalledTimes(1);
  });
});