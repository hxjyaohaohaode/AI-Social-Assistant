import { InputSanitizerService } from './input-sanitizer.service';
import { XssSanitizerInterceptor } from './xss-sanitizer.interceptor';

/**
 * XSS 净化拦截器回归测试
 *
 * 重点覆盖：
 * 1. 2026-08-22 Express 5 兼容性：req.query 为 getter-only，原地净化不抛错
 * 2. 2026-08-23 P2 去腐蚀：普通字符（& ' " 等）不再被 HTML 实体编码，
 *    O'Brien 等正常输入原样保留；SQL 注入特征命中仅告警放行不再 400
 * 3. 危险载荷（script 标签、on* 事件处理器）仍被移除
 */
describe('XssSanitizerInterceptor', () => {
  let interceptor: XssSanitizerInterceptor;

  beforeEach(() => {
    interceptor = new XssSanitizerInterceptor(new InputSanitizerService());
  });

  function createContext(req: Record<string, unknown>) {
    return {
      switchToHttp: () => ({
        getRequest: () => req,
      }),
    } as never;
  }

  function run(ctx: never): void {
    (interceptor.intercept(ctx, { handle: () => undefined } as never) as unknown as void);
  }

  it('getter-only 的 query 不应抛错，且值被原地净化', () => {
    const query = { q: 'Tom & <b>Jerry</b>', page: '2' };
    const req: Record<string, unknown> = {};
    // 模拟 Express 5：query 为仅 getter 属性，赋值即 TypeError
    Object.defineProperty(req, 'query', { get: () => query, enumerable: true });

    expect(() => run(createContext(req))).not.toThrow();
    expect(query.page).toBe('2');
    // 去腐蚀后：& 与 <b> 均为普通字符，原样保留（不再实体编码）
    expect(query.q).toBe('Tom & <b>Jerry</b>');
  });

  it("body 被原地净化（保持同一对象引用），O'Brien 不再被腐蚀", () => {
    const body = { name: "O'Brien <img onerror=x>", age: 18 };
    const ref = body;
    const req = { method: 'POST', body };

    expect(() => run(createContext(req as never))).not.toThrow();
    expect((req.body as Record<string, unknown>)).toBe(ref);
    // 撇号与引号原样保留
    expect(ref.name).toContain("O'Brien");
    expect(ref.name).not.toContain('&quot;');
    expect(ref.name).not.toContain('&#x27;');
    // on* 事件处理器仍被移除
    expect(ref.name).not.toContain('onerror');
  });

  it('skipFields 中的密码与富文本字段原样保留', () => {
    const rawPassword = 'P@ss<>&"\'word';
    const rawContent = '<p onclick=alert(1)>keep me</p>';
    const req = { method: 'POST', body: { password: rawPassword, content: rawContent } };

    expect(() => run(createContext(req as never))).not.toThrow();
    expect((req.body as Record<string, unknown>).password).toBe(rawPassword);
    expect((req.body as Record<string, unknown>).content).toBe(rawContent);
  });

  it('SQL 注入特征不再触发 400：不抛错且输入原样保留（防线在参数化查询）', () => {
    const sqlSample = "' OR 1=1 --";
    const req = { method: 'GET', query: { q: sqlSample } };
    expect(() => run(createContext(req as never))).not.toThrow();
    expect((req.query as Record<string, string>).q).toBe(sqlSample);
  });

  it('script 标签仍被移除（危险载荷移除策略不受去腐蚀影响）', () => {
    const body = { bio: 'hello <script>alert(1)</script> world' };
    const req = { method: 'POST', body };
    expect(() => run(createContext(req as never))).not.toThrow();
    expect((req.body as Record<string, unknown>).bio).toBe('hello  world');
  });
});
