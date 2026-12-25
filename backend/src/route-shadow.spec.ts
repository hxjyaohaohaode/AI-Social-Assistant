/**
 * 路由遮蔽自动检测测试 (P1-01.3)
 *
 * 设计意图：
 *   扫描所有控制器文件，构建路由表（含声明顺序），
 *   检测"参数路由声明在静态路由之前"的遮蔽情况。
 *   例如 @Get(':id') 声明在 @Get('compare') 之前，则 :id 会捕获 "compare"，
 *   导致 /compare 路由永远无法被匹配。
 *
 * 实现策略：
 *   采用文本扫描而非运行时反射，避免控制器依赖注入导致的 import 失败
 *   （与 permission-coverage.spec.ts 同一模式）。
 *   1. 解析每个 .controller.ts 文件的 @Controller 前缀与 @Get/@Post/... 路由
 *   2. 按文件 + HTTP 方法分组，按行号排序得到声明顺序
 *   3. 对每对路由 (A, B) 其中 A 声明早于 B：
 *      - 若 A 的模式比 B 更"一般"（A 在 B 为静态的位置上是 :param），
 *        且 A 能匹配 B 的路径，则判定为遮蔽
 *
 * 来源：spec.md "Requirement: 路由遮蔽修复"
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
  /** 控制器前缀 */
  prefix: string;
  /** 装饰器内路径（不含前缀） */
  routePath: string;
  /** 前缀 + 路径合并后的标准化全路径 */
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
    // @Controller('path')
    const simpleMatch = trimmed.match(/^@Controller\(['"]([^'"]*)['"]\)/);
    if (simpleMatch) return simpleMatch[1];
    // @Controller({ path: 'path', ... })
    const objectMatch = trimmed.match(/@Controller\(\{[^}]*path:\s*['"]([^'"]*)['"]/);
    if (objectMatch) return objectMatch[1];
    // @Controller()
    if (/^@Controller\(\)/.test(trimmed)) return '';
  }
  return '';
}

/** 标准化全路径：合并前缀与路由路径，去除空段与尾部斜杠 */
function normalizeFullPath(prefix: string, routePath: string): string {
  const combined = `${prefix}/${routePath}`;
  return combined
    .split('/')
    .filter((s) => s.length > 0)
    .join('/');
}

/** 将路径拆分为段 */
function splitSegments(fullPath: string): string[] {
  return fullPath.split('/').filter((s) => s.length > 0);
}

/** 判断段是否为参数段（以 : 开头） */
function isParamSegment(segment: string): boolean {
  return segment.startsWith(':');
}

/**
 * 判断 patternA 是否比 patternB "更一般"（more general）。
 * 更一般意味着 patternA 能匹配 patternB 的所有 URL，且至少有一个位置 A 是 :param 而 B 是静态。
 *
 * 规则：
 *   - A=:param, B=任意 → A 在该位置至少与 B 等价
 *   - A=static, B=static → 必须相等，否则不可比
 *   - A=static, B=:param → A 在该位置比 B 更具体，整体不更一般
 *   - 至少一个位置 A=:param 且 B=static → 严格更一般
 */
function isMoreGeneral(patternA: string[], patternB: string[]): boolean {
  if (patternA.length !== patternB.length) return false;
  let strictlyMore = false;
  for (let i = 0; i < patternA.length; i++) {
    const a = patternA[i];
    const b = patternB[i];
    const aIsParam = isParamSegment(a);
    const bIsParam = isParamSegment(b);
    if (aIsParam) {
      if (!bIsParam) strictlyMore = true;
    } else {
      if (bIsParam) return false;
      if (a !== b) return false;
    }
  }
  return strictlyMore;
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
      // @Decorator('path')
      const pathMatch = trimmed.match(
        new RegExp(`${decorator}\\(\\s*['"]([^'"]*)['"]\\s*\\)`),
      );
      if (pathMatch) {
        routePath = pathMatch[1];
      }
      routes.push({
        file: filePath,
        httpMethod: decorator,
        prefix,
        routePath,
        fullPath: normalizeFullPath(prefix, routePath),
        lineNumber: idx + 1,
      });
      break;
    }
  });

  return routes;
}

describe('Route Shadow Detection (P1-01.3)', () => {
  const controllerFiles = findControllerFiles(SRC_DIR);
  const allRoutes: RouteInfo[] = controllerFiles.flatMap(parseControllerFile);

  it('should discover controller files in src/', () => {
    expect(controllerFiles.length).toBeGreaterThanOrEqual(20);
  });

  /**
   * 单控制器内遮蔽检测：
   * 对同一文件、同一 HTTP 方法的路由组，按行号排序后两两比对，
   * 若较早声明的路由模式比较晚声明的更"一般"，则判定为遮蔽。
   */
  it('no parameter route should shadow a later static route within the same controller', () => {
    const violations: string[] = [];

    const groups = new Map<string, RouteInfo[]>();
    for (const route of allRoutes) {
      const key = `${route.file}|${route.httpMethod}`;
      const arr = groups.get(key);
      if (arr) {
        arr.push(route);
      } else {
        groups.set(key, [route]);
      }
    }

    for (const [, groupRoutes] of groups) {
      const sorted = [...groupRoutes].sort((a, b) => a.lineNumber - b.lineNumber);
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          const a = sorted[i];
          const b = sorted[j];
          const aSeg = splitSegments(a.fullPath);
          const bSeg = splitSegments(b.fullPath);
          if (isMoreGeneral(aSeg, bSeg)) {
            violations.push(
              `${a.httpMethod} '${a.fullPath}' (line ${a.lineNumber}) shadows ` +
                `${b.httpMethod} '${b.fullPath}' (line ${b.lineNumber}) in ` +
                path.relative(SRC_DIR, a.file),
            );
          }
        }
      }
    }

    if (violations.length > 0) {
      console.error('Route shadowing violations:\n  - ' + violations.join('\n  - '));
    }
    expect(violations).toEqual([]);
  });
});
