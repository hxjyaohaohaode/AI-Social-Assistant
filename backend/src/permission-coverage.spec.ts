/**
 * 权限覆盖率运行时反射测试（B-02 / Task 1.2.4）
 *
 * 设计意图：
 *   取代原文本级扫描 —— 旧扫描按装饰器名称 grep，而新旧两套装饰器同名
 *   （RequirePermissions），文本检查无法区分元数据 key，属 B-02 根因之一。
 *   本测试通过 require 加载全部控制器文件，用真实 Reflector 读取运行时
 *   元数据，断言每个 HTTP 端点满足三态之一：
 *     1) @Public() 公开
 *     2) 新 key `permissions` 或 `operation` 元数据存在
 *     3) `roles` 元数据存在（由 RolesGuard 校验）
 *   并对 B-02 原 24 个阻断路由 + 5 个顺带迁移路由做守卫级三身份验证：
 *   真实 PermissionGuard 实例 + 真实控制器方法元数据（非文本断言）。
 *
 * 验证深度说明：
 *   本机无 DB/Redis，无法全量 HTTP 启动；守卫级验证通过 mock
 *   ExecutionContext 携带真实 handler/class 引用，使守卫内
 *   reflector.getAllAndOverride 读取到与生产完全一致的装饰器元数据，
 *   真实执行 fail-closed / super_admin 通配 / OR·AND 检查全部分支。
 *
 * 同名类注意：
 *   库中存在两个 RbacController（modules/auth/rbac.controller.ts 与
 *   modules/users/controllers/rbac.controller.ts，M-07 待合并项）。
 *   所有定位必须以 className + 文件相对路径双键区分，防误命中。
 *
 * 信息时效：截至 2026-08-14
 */
import 'reflect-metadata';

// 本测试 require 加载全部控制器文件，import 链会触及 bcrypt 等原生模块；
// 本机/CI 未编译 binding 时 require 直接失败。此处 mock 仅为让模块图可加载，
// 不参与任何断言逻辑（本测试只反射元数据 + 执行守卫，不触达加密行为）。
jest.mock('bcrypt', () => ({
  hash: jest.fn(),
  hashSync: jest.fn(),
  compare: jest.fn(),
  compareSync: jest.fn(),
  genSalt: jest.fn(),
  genSaltSync: jest.fn(),
}));

import * as fs from 'fs';
import * as path from 'path';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
// NestJS 内部常量：控制器路径与 HTTP 方法装饰器写入的元数据 key
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from './modules/auth/guards/permission.guard';
import {
  PERMISSIONS_KEY,
  OPERATION_KEY,
} from './modules/auth/decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from './common/decorators/public.decorator';
import { ROLES_KEY } from './common/decorators/roles.decorator';

/** 旧权限体系元数据 key —— 全库必须零使用（B-02 合并后） */
const LEGACY_RBAC_PERMISSIONS_KEY = 'rbac_permissions';

const SRC_DIR = __dirname;

/** B-02 迁移的 5 个控制器（className + 唯一文件相对路径，双键定位） */
const B02_TARGET_CONTROLLERS: Array<{ className: string; relFile: string }> = [
  { className: 'AuditLogController', relFile: 'common\\audit\\audit-log.controller.ts' },
  { className: 'ContentController', relFile: 'modules\\content\\content.controller.ts' },
  { className: 'RbacController', relFile: 'modules\\users\\controllers\\rbac.controller.ts' },
  { className: 'ReviewController', relFile: 'modules\\review\\review.controller.ts' },
  { className: 'SmartAssetController', relFile: 'modules\\smart-asset-library\\smart-asset.controller.ts' },
];

/** 已发现的控制器文件绝对路径列表 */
const controllerFiles = findControllerFiles(SRC_DIR);

/** require 加载控制器文件并提取 @Controller 类 */
interface DiscoveredController {
  file: string;
  className: string;
  controllerClass: Function;
}

/** 单个 HTTP 端点的运行时元数据快照 */
interface EndpointMetadata {
  controller: string;
  relFile: string;
  handler: string;
  route: string;
  isPublic: boolean;
  permissions?: string[];
  operations?: string[];
  roles?: string[];
  hasLegacyKey: boolean;
}

/**
 * 递归查找所有 .controller.ts 文件（排除 node_modules/dist/test/spec）
 */
function findControllerFiles(dir: string, results: string[] = []): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && ['node_modules', 'dist', 'test', 'coverage'].includes(entry.name)) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findControllerFiles(fullPath, results);
    } else if (
      entry.name.endsWith('.controller.ts') &&
      !entry.name.endsWith('.spec.ts')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * 扫描对象原型链上全部自有方法名。
 *
 * 通过 descriptor.value 判定而非属性访问 —— 类上的 getter（如 auth.controller
 * 的 cookieSecure）在未实例化时访问会执行并抛错（this.configService 未注入）。
 */
function getPrototypeMethodNames(proto: object): string[] {
  const names = new Set<string>();
  let current: object | null = proto;
  while (current && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) {
      if (name === 'constructor') continue;
      const desc = Object.getOwnPropertyDescriptor(current, name);
      // desc.value 仅普通方法存在；getter/setter 访问器不参与 HTTP 路由，跳过
      if (desc && typeof desc.value === 'function') {
        names.add(name);
      }
    }
    current = Object.getPrototypeOf(current);
  }
  return Array.from(names);
}

/**
 * 加载全部控制器并收集端点元数据（模块级执行一次，供全部用例复用）
 *
 * 单文件 require 失败（典型：其他任务的并行编辑中间态、原生模块缺失）时
 * 记入 loadErrors 并跳过 —— 由专用断言保证 B-02 目标控制器必须可加载。
 */
function discoverEndpoints(): {
  controllers: DiscoveredController[];
  endpoints: EndpointMetadata[];
  loadErrors: Array<{ file: string; message: string }>;
} {
  const reflector = new Reflector();
  const controllers: DiscoveredController[] = [];
  const endpoints: EndpointMetadata[] = [];
  const loadErrors: Array<{ file: string; message: string }> = [];

  for (const file of controllerFiles) {
    // 单文件容错：无关模块的并行开发中间态（如编译错误）不应击穿本测试；
    // 失败文件进入 loadErrors 显式告警（jest 输出可见），并由下方专用断言
    // 保证 B-02 目标控制器必须全部加载成功 —— 故障归属清晰，不静默吞错。
    let mod: Record<string, unknown>;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      mod = require(file);
    } catch (error) {
      loadErrors.push({
        file: path.relative(SRC_DIR, file),
        message: error instanceof Error ? error.message.split('\n')[0] : String(error),
      });
      continue;
    }
    const exports = Object.values(mod) as unknown[];

    for (const candidate of exports) {
      if (typeof candidate !== 'function') continue;
      const classPath = Reflect.getMetadata(PATH_METADATA, candidate);
      if (typeof classPath !== 'string') continue;

      const className = candidate.name || 'AnonymousController';
      const relFile = path.relative(SRC_DIR, file);
      controllers.push({ file, className, controllerClass: candidate });

      const baseRoute = classPath.startsWith('/') ? classPath : `/${classPath}`;
      const proto = candidate.prototype;
      for (const methodName of getPrototypeMethodNames(proto)) {
        const handler = (proto as Record<string, unknown>)[methodName] as Function;
        const methodPath = Reflect.getMetadata(PATH_METADATA, handler);
        const httpMethod = Reflect.getMetadata(METHOD_METADATA, handler);
        // 无 HTTP 方法装饰器的方法（辅助函数）跳过
        if (typeof methodPath !== 'string' || httpMethod === undefined) continue;

        // 与守卫完全一致的 getAllAndOverride 读取（handler 优先，class 兜底）
        const permissions = reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
          handler,
          candidate,
        ]);
        const operations = reflector.getAllAndOverride<string[]>(OPERATION_KEY, [
          handler,
          candidate,
        ]);
        const roles = reflector.getAllAndOverride<string[]>(ROLES_KEY, [
          handler,
          candidate,
        ]);
        const isPublic = Boolean(
          reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler, candidate]),
        );

        // 旧 key 检查：直接读取（非 override），handler 与 class 任一携带即算残留
        const hasLegacyKey =
          Reflect.getMetadata(LEGACY_RBAC_PERMISSIONS_KEY, handler) !== undefined ||
          Reflect.getMetadata(LEGACY_RBAC_PERMISSIONS_KEY, candidate) !== undefined;

        endpoints.push({
          controller: className,
          relFile,
          handler: methodName,
          route: `${baseRoute}/${methodPath}`.replace(/\/+$/, '') || '/',
          isPublic,
          permissions,
          operations,
          roles,
          hasLegacyKey,
        });
      }
    }
  }
  return { controllers, endpoints, loadErrors };
}

/** 构造携带真实 handler/class 的 ExecutionContext —— 守卫读到的元数据与生产一致 */
function buildGuardContext(
  handler: Function,
  controllerClass: Function,
  user: unknown,
): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => handler,
    getClass: () => controllerClass,
  } as unknown as ExecutionContext;
}

/** 三种验证身份（permissions 由 JwtStrategy 从角色聚合注入，此处按种子角色构造） */
function superAdminUser(): Record<string, unknown> {
  return {
    id: 'sa-000',
    username: 'superadmin',
    roleCodes: ['super_admin'],
    permissions: ['*'],
  };
}

function viewerUser(): Record<string, unknown> {
  // viewer 角色种子（roles.seed.ts）：仅菜单/数据/分析只读码，无任何业务操作码
  return {
    id: 'u-viewer',
    username: 'viewer',
    roleCodes: ['viewer'],
    permissions: ['menu:dashboard', 'data:own_accounts', 'analytics:view'],
  };
}

function authorizedUserFor(endpoint: EndpointMetadata): Record<string, unknown> {
  // 按端点实际所需码构造"恰好有权"的用户（码集来自运行时元数据，自动跟随声明变化）
  const needed = new Set<string>();
  (endpoint.permissions ?? []).forEach((p) => needed.add(p));
  (endpoint.operations ?? []).forEach((o) => needed.add(o));
  return {
    id: 'u-authorized',
    username: 'authorized',
    roleCodes: ['operator'],
    permissions: Array.from(needed),
  };
}

/** 模块级发现结果（全部用例共享一次扫描） */
const discovery = discoverEndpoints();

/** 双键（className + 唯一文件相对路径）定位控制器，防同名类误命中 */
function locateController(relFile: string): DiscoveredController {
  const normalized = relFile.replace(/[/\\]/g, path.sep);
  const found = discovery.controllers.find(
    (c) => path.relative(SRC_DIR, c.file) === normalized,
  );
  if (!found) {
    throw new Error(`控制器文件 ${relFile} 未在运行时发现（加载失败？）`);
  }
  return found;
}

/** 双键定位端点元数据 */
function locateEndpoint(relFile: string, methodName: string): EndpointMetadata {
  const normalized = relFile.replace(/[/\\]/g, path.sep);
  const ep = discovery.endpoints.find(
    (e) => e.relFile === normalized && e.handler === methodName,
  );
  if (!ep) {
    throw new Error(`端点 ${relFile}#${methodName} 未发现（非 HTTP 方法或加载失败）`);
  }
  return ep;
}

/** 守卫级验证：指定控制器方法在给定身份下应通过 */
function expectGuardPass(relFile: string, methodName: string, user: Record<string, unknown>): void {
  const { controllerClass } = locateController(relFile);
  const proto = controllerClass.prototype as Record<string, unknown>;
  const handler = proto[methodName] as Function;
  const guard = new PermissionGuard(new Reflector());
  expect(guard.canActivate(buildGuardContext(handler, controllerClass, user))).toBe(true);
}

/** 守卫级验证：指定控制器方法在给定身份下应抛 ForbiddenException */
function expectGuard403(relFile: string, methodName: string, user: Record<string, unknown>): void {
  const { controllerClass } = locateController(relFile);
  const proto = controllerClass.prototype as Record<string, unknown>;
  const handler = proto[methodName] as Function;
  const guard = new PermissionGuard(new Reflector());
  expect(() =>
    guard.canActivate(buildGuardContext(handler, controllerClass, user)),
  ).toThrow(ForbiddenException);
}

describe('Permission Coverage — 运行时反射（B-02）', () => {
  it('应发现 ≥40 个控制器文件；B-02 目标控制器必须全部加载成功', () => {
    expect(controllerFiles.length).toBeGreaterThanOrEqual(40);
    if (discovery.loadErrors.length > 0) {
      // 显式告警（不静默）：这些文件未参与下方断言，需人工确认属并行任务中间态
      console.warn(
        '以下控制器文件加载失败（未纳入三态断言，需确认为并行任务中间态而非本任务回归）:',
        discovery.loadErrors,
      );
    }
    expect(discovery.controllers.length).toBeGreaterThanOrEqual(40);
    // B-02 迁移的 5 个控制器：其 import 链属本任务职责，必须全部加载成功
    for (const target of B02_TARGET_CONTROLLERS) {
      const normalized = target.relFile.replace(/[/\\]/g, path.sep);
      const found = discovery.controllers.find(
        (c) => path.relative(SRC_DIR, c.file) === normalized && c.className === target.className,
      );
      expect(found).toBeDefined();
    }
  });

  it('全部 HTTP 端点满足三态之一：@Public / permissions·operation 元数据 / roles 元数据', () => {
    // 全库约 460 端点；容忍个别控制器因并行中间态跳过，下限 300 防扫描逻辑失效
    expect(discovery.endpoints.length).toBeGreaterThanOrEqual(300);
    const violations = discovery.endpoints
      .filter(
        (e) =>
          !e.isPublic &&
          (!e.permissions || e.permissions.length === 0) &&
          (!e.operations || e.operations.length === 0) &&
          (!e.roles || e.roles.length === 0),
      )
      .map((e) => `${e.relFile}#${e.handler} (${e.route})`);
    if (violations.length > 0) {
      console.error('缺少授权元数据的端点（全局守卫将 fail-closed 403）:', violations);
    }
    expect(violations).toEqual([]);
  });

  it('运行时全库不存在旧 rbac_permissions 元数据 key（逐端点反射检查）', () => {
    const legacyOffenders = discovery.endpoints.filter((e) => e.hasLegacyKey);
    expect(legacyOffenders.map((e) => `${e.relFile}#${e.handler}`)).toEqual([]);
  });

  it('源码零旧体系残留：require-permissions.decorator 与旧 common 守卫零引用', () => {
    // 兜底防回归：旧文件被重新创建或被重新 import 时立即失败
    const offenders: string[] = [];
    for (const file of controllerFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      if (
        content.includes('require-permissions.decorator') ||
        content.includes(`guards${path.sep}permission.guard`) ||
        content.includes('guards/permission.guard')
      ) {
        offenders.push(path.relative(SRC_DIR, file));
      }
    }
    expect(offenders).toEqual([]);
    // 旧文件本体必须不存在
    expect(fs.existsSync(path.join(SRC_DIR, 'common/decorators/require-permissions.decorator.ts'))).toBe(false);
    expect(fs.existsSync(path.join(SRC_DIR, 'common/guards/permission.guard.ts'))).toBe(false);
  });
});

describe('B-02 原 24 个阻断路由 + 顺带迁移路由 — 守卫级三身份验证', () => {
  const AUDIT = 'common\\audit\\audit-log.controller.ts';
  const CONTENT = 'modules\\content\\content.controller.ts';
  const RBAC = 'modules\\users\\controllers\\rbac.controller.ts';
  const REVIEW = 'modules\\review\\review.controller.ts';
  const SMART_ASSET = 'modules\\smart-asset-library\\smart-asset.controller.ts';

  // 24 个原确定性 403 路由（迁移前：旧 key 元数据 + 全局守卫 fail-closed）
  const auditRoutes = [
    [AUDIT, 'query'],
    [AUDIT, 'export'],
    [AUDIT, 'getEntityHistory'],
    [AUDIT, 'getUserActions'],
  ] as const;

  const contentRoutes = [
    [CONTENT, 'create'],
    [CONTENT, 'findAll'],
    [CONTENT, 'findById'],
    [CONTENT, 'update'],
    [CONTENT, 'remove'],
    [CONTENT, 'createVersion'],
    [CONTENT, 'getVersions'],
    [CONTENT, 'compareVersions'],
    [CONTENT, 'getVersion'],
    [CONTENT, 'getContentStats'],
  ] as const;

  const rbacRoutes = [
    [RBAC, 'createRole'],
    [RBAC, 'updateRole'],
    [RBAC, 'deleteRole'],
    [RBAC, 'listRoles'],
    [RBAC, 'getRoleDetail'],
    [RBAC, 'listPermissions'],
    [RBAC, 'assignPermissionsToRole'],
    [RBAC, 'assignUserRoles'],
    [RBAC, 'revokeUserRole'],
    [RBAC, 'getUserPermissions'],
  ] as const;

  // 顺带迁移路由（原非 403 阻断，但方法级旧码依赖已删除的局部旧守卫）
  const reviewRoutes = [
    [REVIEW, 'approve'],
    [REVIEW, 'reject'],
  ] as const;

  const smartAssetRoutes = [
    [SMART_ASSET, 'upload'],
    [SMART_ASSET, 'update'],
    [SMART_ASSET, 'remove'],
  ] as const;

  const allRoutes = [
    ...auditRoutes,
    ...contentRoutes,
    ...rbacRoutes,
    ...reviewRoutes,
    ...smartAssetRoutes,
  ];

  it('29 个目标路由全部在运行时发现且非 @Public、携带新体系元数据', () => {
    expect(allRoutes.length).toBe(29);
    for (const [file, method] of allRoutes) {
      const ep = locateEndpoint(file, method);
      expect(ep.isPublic).toBe(false);
      const hasNewMetadata =
        (ep.permissions && ep.permissions.length > 0) ||
        (ep.operations && ep.operations.length > 0);
      expect(hasNewMetadata).toBe(true);
    }
  });

  it.each(allRoutes.map(([f, m]) => [f, m] as [string, string]))(
    'super_admin 通配通过 %s#%s',
    (file, method) => {
      expectGuardPass(file, method, superAdminUser());
    },
  );

  it.each(allRoutes.map(([f, m]) => [f, m] as [string, string]))(
    '恰好持有所需码的用户通过 %s#%s',
    (file, method) => {
      expectGuardPass(file, method, authorizedUserFor(locateEndpoint(file, method)));
    },
  );

  // viewer 对"仅有类级 data:own_accounts 声明"的路由合法通过（种子授予该码），
  // 仅对方法级业务码路由被拒 —— 拆分断言以精确匹配授权语义
  const viewerDeniedRoutes = [
    ...auditRoutes,
    [CONTENT, 'create'],
    [CONTENT, 'update'],
    [CONTENT, 'remove'],
    ...rbacRoutes,
    ...reviewRoutes,
    ...smartAssetRoutes,
  ] as const;

  const viewerAllowedRoutes = [
    [CONTENT, 'findAll'],
    [CONTENT, 'findById'],
    [CONTENT, 'createVersion'],
    [CONTENT, 'getVersions'],
    [CONTENT, 'compareVersions'],
    [CONTENT, 'getVersion'],
    [CONTENT, 'getContentStats'],
  ] as const;

  it.each(viewerDeniedRoutes.map(([f, m]) => [f, m] as [string, string]))(
    'viewer（无业务操作码）被 403 拒绝 %s#%s',
    (file, method) => {
      expectGuard403(file, method, viewerUser());
    },
  );

  it.each(viewerAllowedRoutes.map(([f, m]) => [f, m] as [string, string]))(
    'viewer 持类级 data:own_accounts 通过只读路由 %s#%s',
    (file, method) => {
      expectGuardPass(file, method, viewerUser());
    },
  );

  it.each(allRoutes.map(([f, m]) => [f, m] as [string, string]))(
    '严格无权用户（码集与所需码不相交）被 403 拒绝 %s#%s',
    (file, method) => {
      // menu:settings 不在任何 B-02 路由所需码集合中，且非空 —— 走"缺码 403"分支
      const user = {
        id: 'u-none',
        username: 'no-biz-perms',
        roleCodes: ['viewer'],
        permissions: ['menu:settings'],
      };
      expectGuard403(file, method, user);
    },
  );

  it('ReviewController.approve 保持迁移前 AND 语义：仅有 review.approve 而无 operation:review_content 仍 403', () => {
    // 迁移前 = 全局守卫查类级 operation:review_content AND 旧守卫查方法级 review.approve；
    // 迁移后由 @RequirePermissions + @RequireOperation 双 key 复合表达
    const user = {
      id: 'u-half',
      username: 'half-privileged',
      roleCodes: ['operator'],
      permissions: ['review.approve'],
    };
    expectGuard403(REVIEW, 'approve', user);
  });

  it('ReviewController.reject 保持 AND 语义：仅有 operation:review_content 而无 review.reject 仍 403', () => {
    const user = {
      id: 'u-half2',
      username: 'half-privileged-2',
      roleCodes: ['operator'],
      permissions: ['operation:review_content'],
    };
    expectGuard403(REVIEW, 'reject', user);
  });
});
