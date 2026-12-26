/**
 * 前后端 API 契约漂移扫描脚本（P1-03.3）
 *
 * 设计意图：
 *   扫描后端所有控制器路由 + 前端 services 与 pages 中的 API 调用，
 *   比对两者路径是否一一对应，输出漂移列表。
 *
 * 实现策略：
 *   1. 解析 backend/src/modules 下所有 .controller.ts，提取 @Controller 前缀与路由装饰器
 *   2. 解析 frontend/src/services 与 frontend/src/pages 下所有 .ts/.tsx，
 *      提取 get/post/put/delete/patch 调用路径
 *   3. 标准化路径（将变量占位符统一为 :param）
 *   4. 比对：前端调用路径必须在后端路由表中找到匹配项，否则记为 frontend_unmatched
 *   5. 输出 JSON 报告到 graphify-out/api-contract-scan.json + 控制台摘要
 *
 * 退出码：漂移数 > 0 时退出码 1，否则 0
 *
 * 来源：spec.md P1-03 "Requirement: 契约一致性守护"
 * 信息时效：截至 2026-07-30
 * 【降级声明 2026-08-14】本脚本为辅助工具，不再是主契约防线。
 * 主契约防线已迁移至 OpenAPI 三段式：
 *   1. 后端导出:  backend  npm run openapi:export   -> dist/openapi.json
 *   2. 前端类型:  frontend npm run openapi:types    -> src/types/generated/api.d.ts
 *   3. 契约 diff: 根目录   npm run openapi:diff      -> scripts/openapi-baseline.json 对比
 *
 * 文本级扫描的已知盲区（OpenAPI 装饰器元数据导出天然覆盖）：
 *   - 按行匹配：多行装饰器调用/跨行参数无法识别
 *   - 忽略 root/common 控制器（仅扫描 src/modules 与 src/health.controller 之外的部分）
 *   - SSE 端点（text/event-stream）与非常规方法装饰器
 *   - 别名装饰器（自定义封装的 @Get/@Post 等中间层）
 *   - 动态 URL（运行时拼接的路径表达式）
 *   - 文件级 BASE 路径常量拼接的前缀
 *   - 历史实测：文本扫描 451 条路由 vs AST 实际 460 条（漏 9 条）
 */
import * as fs from 'fs';
import * as path from 'path';

/** 受检 HTTP 方法装饰器 */
const HTTP_DECORATORS = ['@Get', '@Post', '@Put', '@Delete', '@Patch'] as const;
type HttpMethod = (typeof HTTP_DECORATORS)[number];

/** 后端 src 目录绝对路径 */
const BACKEND_SRC_DIR = path.resolve(__dirname, '..', 'src');
/** 前端 src 目录绝对路径 */
const FRONTEND_SRC_DIR = path.resolve(__dirname, '..', '..', 'frontend', 'src');
/** 报告输出路径 */
const REPORT_PATH = path.resolve(__dirname, '..', '..', 'graphify-out', 'api-contract-scan.json');

/** 单条后端路由信息 */
interface BackendRoute {
  method: HttpMethod;
  path: string;
  file: string;
  line: number;
}

/** 单条前端调用信息 */
interface FrontendCall {
  method: HttpMethod;
  path: string;
  file: string;
  line: number;
}

/** 漂移报告结构 */
interface ContractScanReport {
  /** 扫描时间戳（ISO） */
  scannedAt: string;
  /** 契约版本（与 api-contracts.ts 同步） */
  contractVersion: string;
  /** 后端路由总数 */
  backendRoutes: number;
  /** 后端控制器文件数 */
  controllers: number;
  /** 前端调用总数 */
  frontendCalls: number;
  /** 前端调用未在后端找到匹配路由的列表 */
  frontendUnmatched: FrontendCall[];
  /** 漂移总数 = frontendUnmatched.length */
  driftCount: number;
}

// ============================================================
// 路径标准化
// ============================================================

/**
 * 将路径中的 ${var} / :var / {var} 统一为 :param 占位符，
 * 用于比对前端 `${id}` 与后端 `:id` 是否等价。
 *
 * 例：
 *   '/content/${id}/detail' → '/content/:param/detail'
 *   '/content/:id/detail'   → '/content/:param/detail'
 *   '/content/{id}/detail'  → '/content/:param/detail'
 */
function normalizePath(p: string): string {
  if (!p) return '';
  let normalized = p.trim();
  // 移除查询字符串
  const qIdx = normalized.indexOf('?');
  if (qIdx >= 0) normalized = normalized.slice(0, qIdx);
  // ${var} → :param
  normalized = normalized.replace(/\$\{[^}]+\}/g, ':param');
  // {var} → :param
  normalized = normalized.replace(/\{[^}]+\}/g, ':param');
  // :varName → :param（保留 :param 占位符统一）
  normalized = normalized.replace(/:[a-zA-Z_][a-zA-Z0-9_]*/g, ':param');
  // 合并多余斜杠（如 //path → /path），处理空前缀导致的双斜杠
  normalized = normalized.replace(/\/+/g, '/');
  // 末尾斜杠统一移除
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

/** 从装饰器名提取 HTTP 方法 */
function decoratorToMethod(dec: string): HttpMethod | null {
  const map: Record<string, HttpMethod> = {
    '@Get': '@Get',
    '@Post': '@Post',
    '@Put': '@Put',
    '@Delete': '@Delete',
    '@Patch': '@Patch',
  };
  return map[dec] || null;
}

// ============================================================
// 后端控制器扫描
// ============================================================

/** 递归查找所有 .controller.ts 文件（排除 .spec.ts） */
function findControllerFiles(dir: string, results: string[] = []): string[] {
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'test')
    ) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findControllerFiles(fullPath, results);
    } else if (entry.name.endsWith('.controller.ts') && !entry.name.endsWith('.spec.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

/** 从控制器文件解析所有路由 */
function parseControllerRoutes(filePath: string): BackendRoute[] {
  const routes: BackendRoute[] = [];
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  // 步骤1：提取 @Controller 前缀
  let prefix = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('*') || trimmed.startsWith('//')) continue;
    const simpleMatch = trimmed.match(/^@Controller\(['"]([^'"]*)['"]\)/);
    if (simpleMatch) {
      prefix = simpleMatch[1];
      break;
    }
    const objectMatch = trimmed.match(/@Controller\(\{[^}]*path:\s*['"]([^'"]*)['"]/);
    if (objectMatch) {
      prefix = objectMatch[1];
      break;
    }
    if (/^@Controller\(\)/.test(trimmed)) {
      prefix = '';
      break;
    }
  }

  // 步骤2：提取每行 HTTP 方法装饰器
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('*') || trimmed.startsWith('//')) continue;

    for (const dec of HTTP_DECORATORS) {
      // 匹配 @Get('path') / @Post("path") / @Put(`path`) / @Get() 等
      // 使用反向引用确保引号配对：分组1捕获开头引号，分组2捕获路径内容（不含引号）
      const regex = new RegExp(`^${dec}\\(\\s*(?:(['"\`])([^'"\`]*)\\1)?\\s*\\)`);
      const match = trimmed.match(regex);
      if (match) {
        // 分组1=开头引号，分组2=路径内容（不含引号）
        const routePath = match[2] ?? '';
        const method = decoratorToMethod(dec);
        if (!method) continue;
        const fullPath = normalizePath(
          `${prefix.startsWith('/') ? prefix : '/' + prefix}${routePath.startsWith('/') ? routePath : '/' + routePath}`,
        );
        routes.push({
          method,
          path: fullPath,
          file: filePath.replace(/\\/g, '/'),
          line: i + 1,
        });
        break;
      }
    }
  }

  return routes;
}

// ============================================================
// 前端服务调用扫描
// ============================================================

/** 递归查找前端 .ts/.tsx 文件（排除 .umi / node_modules / dist） */
function findFrontendFiles(dir: string, results: string[] = []): string[] {
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      (entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === '.umi' ||
        entry.name === '.umi-production')
    ) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findFrontendFiles(fullPath, results);
    } else if (
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
      !entry.name.endsWith('.spec.ts') &&
      !entry.name.endsWith('.d.ts')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * 从前端文件解析 API 调用路径。
 *
 * 识别模式：
 *   - get<T>('/path', ...) / post<T>('/path', ...) / put<T> / delete<T> / patch<T>
 *   - request.get('/path') / request.post('/path') 等
 *   - api.get('/path') / api.post('/path') 等
 *
 * 忽略：
 *   - 注释行（// 或 *）
 *   - 完全变量化的路径（无法静态分析）
 */
function parseFrontendCalls(filePath: string): FrontendCall[] {
  const calls: FrontendCall[] = [];
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  // 匹配 get/post/put/delete/patch 调用并提取字符串字面量路径
  // 同时支持模板字符串（含 ${var}）
  const methodMap: Record<string, HttpMethod> = {
    get: '@Get',
    post: '@Post',
    put: '@Put',
    delete: '@Delete',
    patch: '@Patch',
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

    // 匹配形如：get<...>('/path') 或 post<...>(`/path`) 或 get('/path')
    // 或 request.get('/path') / api.post('/path')
    const regex =
      /(?:^|[\s.=(])(get|post|put|delete|patch)(?:<[^>]*>)?\s*\(\s*(['"`])([^'"`]*?)\2/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(line)) !== null) {
      const fnName = match[1];
      const rawPath = match[3];
      // 仅扫描以 / 开头的绝对路径（忽略相对 URL 与变量）
      if (!rawPath.startsWith('/')) continue;
      const method = methodMap[fnName];
      if (!method) continue;
      calls.push({
        method,
        path: normalizePath(rawPath),
        file: filePath.replace(/\\/g, '/'),
        line: i + 1,
      });
    }
  }

  return calls;
}

// ============================================================
// 漂移比对
// ============================================================

/**
 * 判断前端调用是否能在后端路由表中找到匹配。
 *
 * 匹配规则：
 *   - method 相同
 *   - 标准化后路径相同（${var} 与 :param 等价）
 */
function isFrontendCallMatched(call: FrontendCall, backendRoutes: BackendRoute[]): boolean {
  return backendRoutes.some(
    (route) => route.method === call.method && route.path === call.path,
  );
}

// ============================================================
// 主流程
// ============================================================

export function scanContracts(): number {
  // 步骤1：扫描后端控制器
  const controllerFiles = findControllerFiles(path.join(BACKEND_SRC_DIR, 'modules'));
  const backendRoutes: BackendRoute[] = [];
  for (const file of controllerFiles) {
    backendRoutes.push(...parseControllerRoutes(file));
  }

  // 步骤2：扫描前端服务与页面调用
  const frontendFiles = findFrontendFiles(FRONTEND_SRC_DIR);
  const frontendCalls: FrontendCall[] = [];
  for (const file of frontendFiles) {
    frontendCalls.push(...parseFrontendCalls(file));
  }

  // 步骤3：比对，找出未匹配的前端调用
  const frontendUnmatched = frontendCalls.filter(
    (call) => !isFrontendCallMatched(call, backendRoutes),
  );

  // 步骤4：构建报告
  const report: ContractScanReport = {
    scannedAt: new Date().toISOString(),
    contractVersion: '1.0.0',
    backendRoutes: backendRoutes.length,
    controllers: controllerFiles.length,
    frontendCalls: frontendCalls.length,
    frontendUnmatched,
    driftCount: frontendUnmatched.length,
  };

  // 步骤5：写入报告文件
  const reportDir = path.dirname(REPORT_PATH);
  if (!fs.existsSync(reportDir)) {
    fs.mkdirSync(reportDir, { recursive: true });
  }
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');

  // 步骤6：控制台摘要
  console.log('='.repeat(60));
  console.log('API 契约漂移扫描报告');
  console.log('='.repeat(60));
  console.log(`扫描时间: ${report.scannedAt}`);
  console.log(`契约版本: ${report.contractVersion}`);
  console.log(`后端路由总数: ${report.backendRoutes}`);
  console.log(`后端控制器文件数: ${report.controllers}`);
  console.log(`前端调用总数: ${report.frontendCalls}`);
  console.log(`漂移数(前端未匹配): ${report.driftCount}`);
  console.log(`报告路径: ${REPORT_PATH}`);
  console.log('-'.repeat(60));

  if (report.driftCount > 0) {
    console.log('\n未匹配的前端调用明细：\n');
    frontendUnmatched.forEach((call, idx) => {
      console.log(
        `${idx + 1}. [${call.method.replace('@', '')}] ${call.path}`,
      );
      console.log(`   文件: ${call.file}:${call.line}`);
    });
    console.log('\n' + '='.repeat(60));
    console.log(`❌ 漂移数 ${report.driftCount} > 0，扫描未通过`);
    console.log('='.repeat(60));
    return 1;
  }

  console.log('\n' + '='.repeat(60));
  console.log('✅ 漂移数 0，扫描通过');
  console.log('='.repeat(60));
  return 0;
}

if (require.main === module) {
  process.exitCode = scanContracts();
}
