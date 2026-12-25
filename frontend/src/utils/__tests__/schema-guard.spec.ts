/**
 * 运行时响应 schema 守卫测试（Task 2.3 移交清单 / Task 6.1.2-b）
 *
 * 覆盖点：parseListLike/parsePageItems/parseDetailLike 容器级降级、
 * safeDateText 无效日期「日期无效」、parseOr 降级不冒泡（fallback + console.warn）、
 * safeArray/safeRecord/ensureDiffDetails/ensureCookieBridgeMetrics 结构补齐。
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  parseListLike,
  parsePageItems,
  parseDetailLike,
  safeDateText,
  safeArray,
  safeRecord,
  parseOr,
  ensureDiffDetails,
  ensureCookieBridgeMetrics,
  trendDataSchema,
} from '../schema-guard';
import { z } from 'zod';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseListLike（容器级数组守卫）', () => {
  it('数组原样返回（保留元素引用）', () => {
    const arr = [{ id: 'a' }, { id: 'b' }];
    expect(parseListLike(arr, 'ctx')).toBe(arr);
  });

  it('对象/null → 降级 [] 并 warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseListLike({ items: [] }, 'ctx/x')).toEqual([]);
    expect(parseListLike(null, 'ctx/x')).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toContain('ctx/x');
  });
});

describe('parsePageItems（分页结构守卫）', () => {
  it('合法分页结构原样透出', () => {
    const items = [{ id: 'a' }];
    expect(parsePageItems({ items, total: 1 }, 'ctx')).toEqual({ items, total: 1 });
  });

  it('items 非数组 → 降级空数组且 total 保留为 0/实际值', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parsePageItems({ items: 'bad', total: 3 }, 'ctx')).toEqual({ items: [], total: 3 });
  });

  it('total 非数字 → 0；raw null → 全兜底', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parsePageItems({ items: [], total: '7' }, 'ctx')).toEqual({ items: [], total: 0 });
    expect(parsePageItems(null, 'ctx')).toEqual({ items: [], total: 0 });
    expect(parsePageItems(undefined, 'ctx')).toEqual({ items: [], total: 0 });
  });
});

describe('parseDetailLike（详情守卫）', () => {
  it('含 string id → 原样返回', () => {
    const row = { id: 'c-1', extra: '保留开放字段' };
    expect(parseDetailLike(row, 'ctx')).toBe(row);
  });

  it('缺 id / id 非字符串 / 非对象 → null + warn', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseDetailLike({ name: 'x' }, 'ctx')).toBeNull();
    expect(parseDetailLike({ id: 123 }, 'ctx')).toBeNull();
    expect(parseDetailLike('string', 'ctx')).toBeNull();
  });
});

describe('safeDateText（日期兜底）', () => {
  it.each([
    ['null → "-"', null],
    ['undefined → "-"', undefined],
    ['空串 → "-"', ''],
  ])('%s', (_name, value) => {
    expect(safeDateText(value)).toBe('-');
  });

  it('无效日期 →「日期无效」（不出现 Invalid Date 字样）', () => {
    expect(safeDateText('not-a-date')).toBe('日期无效');
    expect(safeDateText('2026-13-99')).toBe('日期无效');
  });

  it('合法日期 → zh-CN 本地化文本', () => {
    const text = safeDateText('2026-08-14T08:00:00Z');
    expect(text).not.toBe('日期无效');
    expect(text).toMatch(/2026/);
  });
});

describe('parseOr（严格 schema 降级）', () => {
  it('合法数据 → 解析值（strip 未知键）', () => {
    const parsed = parseOr(
      trendDataSchema,
      { dates: ['2026-08-01'], publishCounts: [1], engagementRates: [0.5], unknownKey: 'x' },
      { dates: [], publishCounts: [], engagementRates: [] },
    );
    expect(parsed).toEqual({ dates: ['2026-08-01'], publishCounts: [1], engagementRates: [0.5] });
  });

  it('非法数据 → fallback + console.warn，绝不向上抛异常', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback = { dates: [], publishCounts: [], engagementRates: [] };
    let result: unknown;
    expect(() => {
      result = parseOr(trendDataSchema, { dates: 'oops' }, fallback, 'dash/trend');
    }).not.toThrow();
    expect(result).toBe(fallback);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('[SchemaGuard] dash/trend');
  });

  it('zod 构造的最小 schema 同样可降级', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const schema = z.object({ code: z.number() });
    expect(parseOr(schema, { code: 'NaN' }, { code: -1 }, 't')).toEqual({ code: -1 });
  });
});

describe('工具型守卫', () => {
  it('safeArray：数组原样、其他 → []', () => {
    expect(safeArray([1, 2])).toEqual([1, 2]);
    expect(safeArray(null)).toEqual([]);
    expect(safeArray({ length: 2 })).toEqual([]);
  });

  it('safeRecord：对象返回、数组/null → {}', () => {
    expect(safeRecord({ a: 1 })).toEqual({ a: 1 });
    expect(safeRecord([1])).toEqual({});
    expect(safeRecord(null)).toEqual({});
  });

  it('ensureDiffDetails：对象透传、其他 → {}', () => {
    expect(ensureDiffDetails({ k: 1 })).toEqual({ k: 1 });
    expect(ensureDiffDetails(null)).toEqual({});
    expect(ensureDiffDetails([1, 2])).toEqual({});
  });

  it('ensureCookieBridgeMetrics：畸形/空响应补齐嵌套 Record 结构（Object.keys 可安全消费）', () => {
    const fixed = ensureCookieBridgeMetrics<Record<string, unknown>>(null as never);
    const f = fixed as unknown as {
      cookies: { byStatus: Record<string, number> };
      events: { last24h: { bySeverity: Record<string, number> } };
      publishRecords: { last24h: { bySource: Record<string, number> } };
    };
    expect(() => Object.keys(f.cookies.byStatus)).not.toThrow();
    expect(() => Object.keys(f.events.last24h.bySeverity)).not.toThrow();
    expect(() => Object.keys(f.publishRecords.last24h.bySource)).not.toThrow();

    const partial = ensureCookieBridgeMetrics({ cookies: { byStatus: { healthy: 3 } }, extra: '保留' });
    expect((partial as Record<string, unknown>).extra).toBe('保留');
    expect((partial as { cookies: { byStatus: Record<string, number> } }).cookies.byStatus).toEqual({
      healthy: 3,
    });
  });
});