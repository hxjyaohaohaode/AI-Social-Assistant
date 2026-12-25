/**
 * 路由重复自动检测测试 (P1-02.3)
 *
 * 设计意图：
 *   扫描所有控制器文件，构建全局路由表，
 *   检测同一 HTTP 方法 + 同一标准化全路径的重复注册。
 *   例如 POST /sprite-assistant/feedback 在两个控制器中各注册一次，
 *   会导致 NestJS 启动告警且行为不确定。
 *
 * 实现策略：
 *   采用文本扫描（与 route-shadow.spec.ts / permission-coverage.spec.ts 同一模式）。
 *   1. 解析每个 .controller.ts 文件的 @Controller 前缀与 @Get/@Post/... 路由
 *   2. 标准化全路径（前缀 + 路由路径，去除空段）
 *   3. 按 (HTTP 方法 + 全路径) 分组，超过 1 条即为重复
 *
 * 来源：spec.md "Requirement: 路由遮蔽修复"（P1-02 重复路由去重）
 * 信息时效：截至 2026-07-30
 */
import * as fs from 'fs';
import * as path from 'path';

/** 受检 HTTP 方法装饰器 */
const HTTP_DECORATORS = ['@Get', '@Post', '@Put', '@Delete', '@Patch'] as const;
type HttpMethod = typeof HTTP_DECORATORS[number];

/** 单条路由信息 */
interface RouteInfo {
  file: string;
  httpMethod: HttpMethod;
  /** 标准化全路径（前缀 + 路由路径） */
  fullPath: string;
  /** 装饰器所在行号（1-based） */
  lineNumber: number;
}

/** 后端 src 目录（Jest rootDir） */
const SRC_DIR = __dirname;

/** 递归查找所有 .controller.ts 文件 */
function findControllerFiles(dir: string, results: string[] = []): string[] {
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

/** 从文件内容中解析 @Controller 前缀 */
function extractControllerPrefix(lines: string[]): string {
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('*') || trimmed.startsWith('//')) continue;
    const simpleMatch = trimmed.match(/^@Controller\(['"]([^'"]*)['"]\)/);
    if (simpleMatch) return simpleMatch[1];
    const objectMatch = trimmed.match(/@Controller\(\{[^}]*path:\s*['"]([^'"]*)['"]/);
    if (objectMatch) return objectMatch[1];
    if (/^@Controller\(\)/.test(trimmed)) return '';
  }
  return '';
}

/** 标准化全路径：合并前缀与路由路径，去除空段 */
function normalizeFullPath(prefix: string, routePath: string): string {
  return `${prefix}/${routePath}`
    .split('/')
    .filter((s) => s.length > 0)
    .join('/');
}

/** 解析单个控制器文件，提取所有路由信息 */
function parseControllerFile(filePath: string): RouteInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  const prefix = extractControllerPrefix(lines);
  const routes: RouteInfo[] = [];

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('*') || trimmed.startsWith('//')) return;
    for (const decorator of HTTP_DECORATORS) {
      if (!trimmed.startsWith(decorator)) continue;
      let routePath = '';
      const pathMatch = trimmed.match(
        new RegExp(`${decorator}\\(\\s*['"]([^'"]*)['"]\\s*\\)`),
      );
      if (pathMatch) routePath = pathMatch[1];
      routes.push({
        file: filePath,
        httpMethod: decorator,
        fullPath: normalizeFullPath(prefix, routePath),
        lineNumber: idx + 1,
      });
      break;
    }
  });

  return routes;
}

describe('Route Dedup Detection (P1-02.3)', () => {
  const controllerFiles = findControllerFiles(SRC_DIR);
  const allRoutes: RouteInfo[] = controllerFiles.flatMap(parseControllerFile);

  it('should discover controller files in src/', () => {
    expect(controllerFiles.length).toBeGreaterThanOrEqual(20);
  });

  /**
   * 全局重复检测：
   * 按 (HTTP 方法 + 标准化全路径) 分组，超过 1 条即为重复注册。
   */
  it('no duplicate (httpMethod + fullPath) registration across all controllers', () => {
    const groups = new Map<string, RouteInfo[]>();
    for (const route of allRoutes) {
      const key = `${route.httpMethod} ${route.fullPath}`;
      const arr = groups.get(key);
      if (arr) {
        arr.push(route);
      } else {
        groups.set(key, [route]);
      }
    }

    const violations: string[] = [];
    for (const [key, groupRoutes] of groups) {
      if (groupRoutes.length > 1) {
        const locations = groupRoutes
          .map(
            (r) =>
              `${path.relative(SRC_DIR, r.file)}:${r.lineNumber}`,
          )
          .join(', ');
        violations.push(`${key} → ${groupRoutes.length} 处: ${locations}`);
      }
    }

    if (violations.length > 0) {
      console.error('Duplicate route registrations:\n  - ' + violations.join('\n  - '));
    }
    expect(violations).toEqual([]);
  });
});
