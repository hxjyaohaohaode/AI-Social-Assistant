/**
 * 前后端 API 契约守护测试 (P1-03.4)
 *
 * 设计意图：
 *   作为 CI 守护门，确保前后端 API 契约一致性不被破坏。
 *   与 contract-scan.ts 互补：扫描脚本输出 JSON 报告，本测试验证报告不变量。
 *
 * 验证内容：
 *   1. graphify-out/api-contract-scan.json 存在且 driftCount === 0
 *   2. frontend/src/types/api-contracts.ts 存在且导出关键契约类型
 *   3. backend/scripts/contract-scan.ts 存在
 *   4. package.json 含 contract:scan 脚本
 *   5. 关键后端控制器路由前缀不变（auth/leads/smart-assets/matrix/content）
 *
 * 来源：spec.md P1-03 "Requirement: 契约一致性守护"
 * 信息时效：截至 2026-07-30
 */
import * as fs from 'fs';
import * as path from 'path';
import { scanContracts } from '../scripts/contract-scan';

/** 后端根目录（test/ 的父目录） */
const BACKEND_ROOT = path.resolve(__dirname, '..');
/** 项目根目录 */
const PROJECT_ROOT = path.resolve(BACKEND_ROOT, '..');
/** 前端 src 目录 */
const FRONTEND_SRC = path.resolve(PROJECT_ROOT, 'frontend', 'src');
/** 后端 src 目录 */
const BACKEND_SRC = path.resolve(BACKEND_ROOT, 'src');
/** 契约扫描报告路径 */
const REPORT_PATH = path.resolve(PROJECT_ROOT, 'graphify-out', 'api-contract-scan.json');
/** api-contracts.ts 路径 */
const API_CONTRACTS_PATH = path.resolve(FRONTEND_SRC, 'types', 'api-contracts.ts');
/** contract-scan.ts 路径 */
const SCAN_SCRIPT_PATH = path.resolve(BACKEND_ROOT, 'scripts', 'contract-scan.ts');

/** 安全读取 JSON 文件（失败时返回 null 并给出明确错误） */
function readJsonSafe(filePath: string): Record<string, unknown> | null {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(content) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 安全读取文本文件 */
function readTextSafe(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8');
}

/** 从控制器文件提取 @Controller 前缀 */
function extractControllerPrefix(filePath: string): string | null {
  const content = readTextSafe(filePath);
  const lines = content.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('*') || trimmed.startsWith('//')) continue;
    const simpleMatch = trimmed.match(/^@Controller\(['"]([^'"]*)['"]\)/);
    if (simpleMatch) return simpleMatch[1];
    const objectMatch = trimmed.match(/@Controller\(\{[^}]*path:\s*['"]([^'"]*)['"]/);
    if (objectMatch) return objectMatch[1];
    if (/^@Controller\(\)/.test(trimmed)) return '';
  }
  return null;
}

describe('API Contract Guard (P1-03.4)', () => {
  // ============================================================
  // 契约扫描报告不变量
  // ============================================================
  describe('契约扫描报告 (api-contract-scan.json)', () => {
    // 从当前源码生成报告，避免依赖上次构建产物或误读过期结果。
    beforeAll(() => {
      expect(scanContracts()).toBe(0);
    });

    it('报告文件应存在', () => {
      expect(fs.existsSync(REPORT_PATH)).toBe(true);
    });

    it('报告应为合法 JSON 且可解析', () => {
      const report = readJsonSafe(REPORT_PATH);
      expect(report).not.toBeNull();
    });

    it('driftCount 必须为 0（契约扫描通过）', () => {
      const report = readJsonSafe(REPORT_PATH);
      expect(report).not.toBeNull();
      expect(report?.driftCount).toBe(0);
    });

    it('backendRoutes 应大于 0（后端路由表非空）', () => {
      const report = readJsonSafe(REPORT_PATH);
      expect(report).not.toBeNull();
      const count = report?.backendRoutes as number | undefined;
      expect(typeof count).toBe('number');
      expect(count).toBeGreaterThan(0);
    });

    it('frontendCalls 应大于 0（前端调用表非空）', () => {
      const report = readJsonSafe(REPORT_PATH);
      expect(report).not.toBeNull();
      const count = report?.frontendCalls as number | undefined;
      expect(typeof count).toBe('number');
      expect(count).toBeGreaterThan(0);
    });

    it('frontendUnmatched 应为空数组（无未匹配前端调用）', () => {
      const report = readJsonSafe(REPORT_PATH);
      expect(report).not.toBeNull();
      const unmatched = report?.frontendUnmatched as unknown[] | undefined;
      expect(Array.isArray(unmatched)).toBe(true);
      expect(unmatched?.length).toBe(0);
    });
  });

  // ============================================================
  // api-contracts.ts 类型定义文件
  // ============================================================
  describe('api-contracts.ts 契约类型定义', () => {
    it('文件应存在', () => {
      expect(fs.existsSync(API_CONTRACTS_PATH)).toBe(true);
    });

    it('应导出 ApiResponse 接口（统一响应包装）', () => {
      const content = readTextSafe(API_CONTRACTS_PATH);
      expect(content).toMatch(/export\s+interface\s+ApiResponse\s*<[^>]*>/);
    });

    it('应导出 PaginatedResponse 接口（分页响应）', () => {
      const content = readTextSafe(API_CONTRACTS_PATH);
      expect(content).toMatch(/export\s+interface\s+PaginatedResponse/);
    });

    it('应包含契约版本号注释', () => {
      const content = readTextSafe(API_CONTRACTS_PATH);
      // 文件头部应注明来源为 P1-03 契约一致性守护
      expect(content).toContain('P1-03');
    });
  });

  // ============================================================
  // contract-scan.ts 扫描脚本
  // ============================================================
  describe('contract-scan.ts 扫描脚本', () => {
    it('脚本文件应存在', () => {
      expect(fs.existsSync(SCAN_SCRIPT_PATH)).toBe(true);
    });

    it('脚本应输出到 graphify-out/api-contract-scan.json', () => {
      const content = readTextSafe(SCAN_SCRIPT_PATH);
      expect(content).toContain('api-contract-scan.json');
    });

    it('脚本应定义 normalizePath 路径标准化函数', () => {
      const content = readTextSafe(SCAN_SCRIPT_PATH);
      expect(content).toContain('function normalizePath');
    });

    it('脚本应在漂移数 > 0 时返回退出码 1', () => {
      const content = readTextSafe(SCAN_SCRIPT_PATH);
      expect(content).toMatch(/return\s+1/);
    });
  });

  // ============================================================
  // package.json 脚本配置
  // ============================================================
  describe('package.json contract:scan 脚本', () => {
    it('package.json 应包含 contract:scan 脚本', () => {
      const pkgPath = path.resolve(BACKEND_ROOT, 'package.json');
      const pkg = JSON.parse(readTextSafe(pkgPath));
      expect(pkg.scripts).toHaveProperty('contract:scan');
    });

    it('contract:scan 脚本应调用 contract-scan.ts', () => {
      const pkgPath = path.resolve(BACKEND_ROOT, 'package.json');
      const pkg = JSON.parse(readTextSafe(pkgPath));
      const scripts = pkg.scripts as Record<string, string> | undefined;
      const script = scripts?.['contract:scan'];
      expect(script).toContain('contract-scan.ts');
    });
  });

  // ============================================================
  // 关键后端控制器路由前缀不变量
  // 防止误改控制器前缀导致全量契约漂移
  // ============================================================
  describe('关键后端控制器路由前缀不变量', () => {
    const expectedPrefixes: Array<{ file: string; prefix: string }> = [
      { file: 'auth/auth.controller.ts', prefix: 'auth' },
      { file: 'lead-engine/lead-engine.controller.ts', prefix: 'leads' },
      { file: 'smart-asset-library/smart-asset.controller.ts', prefix: 'smart-assets' },
      { file: 'matrix/matrix.controller.ts', prefix: 'matrix' },
      { file: 'content/content.controller.ts', prefix: 'content' },
    ];

    expectedPrefixes.forEach(({ file, prefix }) => {
      it(`@Controller('${prefix}') 应存在于 ${file}`, () => {
        const filePath = path.resolve(BACKEND_SRC, 'modules', file);
        expect(fs.existsSync(filePath)).toBe(true);
        const actualPrefix = extractControllerPrefix(filePath);
        expect(actualPrefix).toBe(prefix);
      });
    });
  });

  // ============================================================
  // 关键 API 路由存在性不变量
  // 防止误删核心路由（登录、列表、详情）
  // ============================================================
  describe('关键 API 路由存在性不变量', () => {
    /** 检查指定控制器文件中是否存在特定 HTTP 方法 + 路由路径 */
    function expectRouteExists(
      controllerFile: string,
      method: 'Get' | 'Post' | 'Put' | 'Patch' | 'Delete',
      routePath: string,
    ): void {
      const filePath = path.resolve(BACKEND_SRC, 'modules', controllerFile);
      expect(fs.existsSync(filePath)).toBe(true);
      const content = readTextSafe(filePath);
      if (routePath === '') {
        // 空路径：匹配 @Get() 或 @Get('') 两种形式
        const emptyPattern = new RegExp(`@${method}\\(\\s*(?:['"\`]['"\`])?\\s*\\)`);
        expect(content).toMatch(emptyPattern);
      } else {
        // 构造正则：@Method('path') 或 @Method("path") 或 @Method(`path`)
        const escaped = routePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(`@${method}\\(\\s*['"\`]${escaped}['"\`]`);
        expect(content).toMatch(pattern);
      }
    }

    it('POST /auth/login 应存在（登录认证）', () => {
      expectRouteExists('auth/auth.controller.ts', 'Post', 'login');
    });

    it('POST /auth/refresh 应存在（刷新令牌）', () => {
      expectRouteExists('auth/auth.controller.ts', 'Post', 'refresh');
    });

    it('GET /leads 应存在（线索列表）', () => {
      expectRouteExists('lead-engine/lead-engine.controller.ts', 'Get', '');
    });

    it('POST /smart-assets/upload 应存在（素材上传）', () => {
      expectRouteExists('smart-asset-library/smart-asset.controller.ts', 'Post', 'upload');
    });

    it('POST /smart-assets/semantic-search 应存在（语义搜索核心能力）', () => {
      expectRouteExists('smart-asset-library/smart-asset.controller.ts', 'Post', 'semantic-search');
    });
  });

  // ============================================================
  // 前端关键 Service 函数存在性不变量
  // ============================================================
  describe('前端关键 Service 函数存在性不变量', () => {
    /** 检查指定 service 文件中是否存在特定导出函数 */
    function expectExportExists(serviceFile: string, funcName: string): void {
      const filePath = path.resolve(FRONTEND_SRC, 'services', serviceFile);
      expect(fs.existsSync(filePath)).toBe(true);
      const content = readTextSafe(filePath);
      const pattern = new RegExp(`export\\s+function\\s+${funcName}\\s*<`);
      const altPattern = new RegExp(`export\\s+function\\s+${funcName}\\s*\\(`);
      expect(pattern.test(content) || altPattern.test(content)).toBe(true);
    }

    it('auth.ts 应导出 login 函数', () => {
      const filePath = path.resolve(FRONTEND_SRC, 'services', 'auth.ts');
      const content = readTextSafe(filePath);
      expect(content).toMatch(/export\s+(async\s+)?function\s+login\s*\(/);
    });

    it('leads.ts 应导出 getLeads 函数', () => {
      expectExportExists('leads.ts', 'getLeads');
    });

    it('smart-asset.ts 应导出 uploadSmartAsset 函数', () => {
      expectExportExists('smart-asset.ts', 'uploadSmartAsset');
    });

    it('smart-asset.ts 应导出 semanticSearch 函数', () => {
      expectExportExists('smart-asset.ts', 'semanticSearch');
    });
  });
});
