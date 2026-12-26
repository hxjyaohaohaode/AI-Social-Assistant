/**
 * 前后端 API 契约对齐门禁（全量对齐审计 2026-08-15 固化）
 *
 * 设计意图（三层防线）：
 *   1. 零断链门禁（核心）：静态枚举 frontend/src 全部 API 调用
 *      （services 层 axios 封装 get/post/put/patch/del、裸 api.get、
 *       以及页面/工具层 fetch / sendBeacon），归一化路径参数段后，
 *      必须命中 backend/src controller 装饰器静态枚举出的"方法+路径"集合。
 *      任何 A 类断链（后端不存在）与 C 类方法不匹配直接让测试失败。
 *   2. openapi.json 交叉验证：若 backend/dist/openapi.json 存在
 *      （CI openapi-contract job 产物；本机无 DB 可跳过），
 *      断言静态枚举与其双向一致，防止静态解析器本身漏报。
 *   3. 基线计数：前后端路由/调用数量固化快照，异常增减显式失败，
 *      强迫变更者确认契约影响（而非静默漂移）。
 *
 * 已知豁免（Swagger 文档排除项，非路由缺失）：
 *   - POST /api/internal/cookie-bridge/webhook（Python 桥内部回调，存在于源码但不在 openapi 文档）
 *
 * 当前基线 backendOps=490 / frontendCalls=355（axios 350 + fetch/sendBeacon 5）
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// ---------- 路径定位 ----------
const frontendRoot = path.resolve(__dirname, '..', '..'); // src/
const repoRoot = path.resolve(frontendRoot, '..', '..'); // 仓库根
const backendSrc = path.join(repoRoot, 'backend', 'src');
const openapiPath = path.join(repoRoot, 'backend', 'dist', 'openapi.json');

// ---------- 工具 ----------
function walk(dir: string, pick: (f: string) => boolean, skip?: (f: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (skip?.(name)) continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) out.push(...walk(p, pick, skip));
    else if (pick(name)) out.push(p);
  }
  return out;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** 路径参数段归一化：${id} / {id} / :id → {}，剥 query、剥全局 /api 前缀 */
function normalize(url: string): string {
  const u = url.replace(/\?.*$/, '');
  const segs = u.split('/').filter(Boolean);
  if (segs[0] === 'api') segs.shift();
  return segs.map((s) => (s.includes('${') || /^\{.+\}$/.test(s) || s.startsWith(':') ? '{}' : s)).join('/');
}

// ---------- 后端路由静态枚举 ----------
type Route = { method: string; path: string; key: string };

function collectBackendRoutes(): Route[] {
  const files = walk(
    backendSrc,
    (f) => f.endsWith('.controller.ts'),
    (d) => d === 'node_modules',
  );
  const routes: Route[] = [];
  const SSE_AS_GET: Record<string, string> = { Sse: 'get' };
  for (const f of files) {
    const src = stripComments(fs.readFileSync(f, 'utf8'));
    const ctrl = src.match(/@Controller\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/);
    const prefix = ctrl ? (ctrl[1] ?? '') : '';
    const re = /@(Get|Post|Put|Patch|Delete|Sse)\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const method = (SSE_AS_GET[m[1]] ?? m[1]).toLowerCase();
      const full = [prefix, m[2] ?? ''].filter(Boolean).join('/');
      routes.push({ method, path: `/api/${full}`, key: `${method} ${normalize(`/api/${full}`)}` });
    }
  }
  return routes;
}

// ---------- 前端调用静态枚举 ----------
type Call = { file: string; line: number; fn: string; url: string; method: string };

function collectFrontendCalls(): Call[] {
  const files = walk(
    frontendRoot,
    (f) => /\.(ts|tsx)$/.test(f),
    (d) => d === '.umi' || d === '.umi-production' || d === '__tests__' || d === 'test',
  ).filter((f) => !/\.(test|spec)\.(ts|tsx)$/.test(f));

  // axios 封装调用（泛型支持一层嵌套）；fetch / sendBeacon 直调
  const axiosRe =
    /\b(get|post|put|patch|del|api\.get|api\.post|api\.put|api\.patch|api\.delete)\s*(?:<(?:[^<>]|<[^<>]*>)*>)?\(\s*(['"`])([^'"`]+)\2/g;
  const fetchRe = /\b(?:fetch|sendBeacon)\(\s*(['"`])([^'"`]+)\1/g;

  const calls: Call[] = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    // 文件内字符串常量（BASE/API_BASE 等，值为空串或以 / 开头），用于还原模板前缀
    // 2026-08-22：扩展识别两类新写法 —— 带类型注解的常量与
    // "process.env.X || '字面量'" 回退式常量（如 services/api.ts 与 services/chat.ts 的
    //   const API_BASE_URL: string = process.env.API_BASE_URL || '/api'），
    // 使 chat-proxy SSE 直连 fetch 在静态枚举中保持可见，避免契约门禁覆盖面静默缩水。
    const constMap: Record<string, string> = {};
    for (const cm of src.matchAll(
      /const\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*:\s*[A-Za-z][A-Za-z0-9_<>[\].]*)?\s*=\s*(?:process\.env\.[A-Z_][A-Z0-9_]*\s*\|\|\s*)?(['"`])([^'"`]*)\2/g,
    )) {
      if (cm[3] === '' || cm[3].startsWith('/')) constMap[cm[1]] = cm[3];
    }
    const rel = path.relative(frontendRoot, f).split(path.sep).join('/');
    const lines = src.split(/\r?\n/);
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
      const record = (fn: string, urlRaw: string, method: string) => {
        // 仅还原全大写字符串常量（BASE/API_BASE 等）；${id}/${jobId} 等驼峰模板
        // 一律视为路径参数段，交由 normalize 归一化为 {}
        const url = urlRaw.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (_x, name) =>
          constMap[name] !== undefined ? constMap[name] : `\${${name}}`,
        );
        if (!url.startsWith('/') || url.startsWith('/__umi')) return;
        calls.push({ file: rel, line: i + 1, fn, url, method });
      };
      axiosRe.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = axiosRe.exec(line))) {
        const fn = m[1];
        const method = fn.startsWith('api.') ? fn.slice(4) : fn === 'del' ? 'delete' : fn;
        record(fn, m[3], method.toUpperCase());
      }
      fetchRe.lastIndex = 0;
      while ((m = fetchRe.exec(line))) {
        // fetch/sendBeacon 一律视为 GET/POST 由调用方定，此处按端点存在性校验：
        // URL 存在于后端即可（route-performance/web-vitals 为 POST，chat-proxy 为 POST，copywriting stream 为 GET）
        record('fetch', m[2], 'ANY');
      }
    });
  }
  return calls;
}

// ---------- 断言基线 ----------
// 两类私有素材各增加一个只读下载接口。文件 URL 来自素材记录，不增加静态调用点。
const BACKEND_OPS_BASELINE = 490;
// 357 → 354（全局缺陷清剿任务 2 死代码删除，2026-08-15）：
// 删除 workbench 页面目录（-1 调用）、ai-studio/copywriting 页面及配套组件（-1 调用）、
// settings/team 页面（-1 调用）共减少 3 处前端 API 调用点；后端路由基线不变（488）。
// 354 → 355（实时通道与 API 层全量修复，2026-08-22）：
// services/chat.ts 两处 SSE 直连 fetch 改走构建期注入的 API_BASE_URL（/chat-proxy 端点不变）；
// 同时扫描器 constMap 增强（识别 "process.env.X || '字面量'" 回退式常量，见 collectFrontendCalls
// 内注释），使 services/api.ts:75 的 POST /auth/refresh 单飞刷新调用首次纳入静态枚举（+1），
// 属覆盖面修复而非新增接口；后端路由基线不变（488）。
const FRONTEND_CALLS_BASELINE = 355;
/** fetch/sendBeacon 调用按端点存在性校验（方法不可靠），此豁免集合外仍需路径命中 */
const OPENAPI_DOC_EXCLUSIONS = new Set(['post internal/cookie-bridge/webhook']);

describe('前后端 API 契约对齐门禁', () => {
  const backendRoutes = collectBackendRoutes();
  const backendKeys = new Set(backendRoutes.map((r) => r.key));
  const backendPathOnly = new Set(backendRoutes.map((r) => r.key.split(' ').slice(1).join(' ')));
  const calls = collectFrontendCalls();

  it('静态枚举能力自检：后端路由与前端调用均非空', () => {
    expect(backendRoutes.length).toBeGreaterThan(400);
    expect(calls.length).toBeGreaterThan(300);
  });

  it('A/C 类零断链：前端全部调用必须命中后端路由（方法+归一化路径）', () => {
    const broken: string[] = [];
    const methodMismatch: string[] = [];
    for (const c of calls) {
      const norm = normalize(c.url);
      if (c.method === 'ANY') {
        // fetch/sendBeacon：仅校验端点存在（方法在运行时字面量中确定）
        if (!backendPathOnly.has(norm)) broken.push(`${c.fn} ${c.url} @ ${c.file}:${c.line}`);
        continue;
      }
      if (backendKeys.has(`${c.method.toLowerCase()} ${norm}`)) continue;
      if (backendPathOnly.has(norm)) {
        methodMismatch.push(`${c.method} ${c.url} @ ${c.file}:${c.line}`);
      } else {
        broken.push(`${c.method} ${c.url} @ ${c.file}:${c.line}`);
      }
    }
    expect(broken, `A 类断链（前端调用但后端不存在）:\n${broken.join('\n')}`).toEqual([]);
    expect(methodMismatch, `C 类方法不匹配:\n${methodMismatch.join('\n')}`).toEqual([]);
  });

  it('基线计数：路由/调用数量漂移需显式更新本快照并确认契约影响', () => {
    expect(backendKeys.has('get asset-files/library')).toBe(true);
    expect(backendKeys.has('get asset-files/fixed')).toBe(true);
    expect(backendRoutes.length).toBe(BACKEND_OPS_BASELINE);
    expect(calls.length).toBe(FRONTEND_CALLS_BASELINE);
  });

  describe('openapi.json 交叉验证（产物存在时执行）', () => {
    const exists = fs.existsSync(openapiPath);
    it.skipIf(!exists)('静态枚举与 openapi.json 双向一致', () => {
      const doc = JSON.parse(fs.readFileSync(openapiPath, 'utf8')) as {
        paths: Record<string, Record<string, unknown>>;
      };
      const openKeys = new Set<string>();
      for (const [p, item] of Object.entries(doc.paths)) {
        for (const meth of ['get', 'post', 'put', 'patch', 'delete']) {
          if (item[meth]) openKeys.add(`${meth} ${normalize(p)}`);
        }
      }
      const onlyStatic = [...backendKeys].filter(
        (k) => !openKeys.has(k) && !OPENAPI_DOC_EXCLUSIONS.has(k),
      );
      const onlyOpen = [...openKeys].filter((k) => !backendKeys.has(k));
      expect(onlyStatic, `源码存在但 openapi 缺失（可能为文档排除项，需更新豁免清单）:\n${onlyStatic.join('\n')}`).toEqual([]);
      expect(onlyOpen, `openapi 存在但源码找不到（文档过时，请重新 openapi:export）:\n${onlyOpen.join('\n')}`).toEqual([]);
    });
  });
});
