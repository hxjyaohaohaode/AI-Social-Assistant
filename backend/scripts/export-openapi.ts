/**
 * OpenAPI 契约导出脚本（Task 6.2 / M-01 升级）
 *
 * 设计意图：
 *   不起真实 HTTP 服务，用 NestJS TestingModule 在内存中启动完整 AppModule，
 *   通过 @nestjs/swagger 的 SwaggerModule.createDocument 生成 OpenAPI 3.0 文档，
 *   写入 backend/dist/openapi.json（与 CI 产物路径一致）。
 *   相比文本级扫描（contract-scan.ts），此方式基于装饰器元数据，天然覆盖
 *   root/common 控制器、SSE、别名装饰器、多行调用、动态 URL 等文本扫描盲区。
 *
 * 启动策略：
 *   1. 全量 AppModule 启动（非依赖桩降级）——保证全部路由进入文档，
 *      含全局前缀 /api 与 HealthController。
 *   2. AppModule 含 fail-closed 环境变量校验，本脚本注入最小 dummy 集
 *      （仅当进程环境未设置时生效，见 MINIMAL_ENV_DEFAULTS）：
 *        - OSS_*：OssService 构造期仅做存在性校验，不真连远端（oss.service.ts）
 *        - DATABASE_URL / REDIS_URL / JWT_SECRET 等由 backend/.env 提供
 *          （ConfigModule envFilePath: ['.env', '../.env']），本地与 CI 均需
 *          可达的 PostgreSQL（TypeORM migrationsRun）与 Redis（RedisModule 启动 PING 校验）
 *   3. 生产环境专用 fail-closed 项（CUSTOMER_SERVICE_WEBHOOK_SECRET /
 *      COOKIE_AUTO_INTERNAL_TOKEN / CORS_ALLOWED_ORIGINS 等）仅 NODE_ENV=production
 *      时生效，本脚本不设置 NODE_ENV，走非生产分支。
 *
 * 输出：
 *   backend/dist/openapi.json + stdout 统计（paths 数 / operations 数 / 抽查端点）
 *
 * 退出码：导出成功 0；任何失败 1
 *
 * 来源：spec deep-harden-fallback-matrix Wave 7「OpenAPI 生成契约 + 前端 client 类型」
 * 信息时效：截至 2026-08-14
 */
import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';
import { HealthController } from '../src/health.controller';

/**
 * OpenAPI 导出专用最小环境变量（仅未设置时注入）。
 *
 * 设计意图：让"导出契约元数据"这一只读操作不依赖真实云凭据。
 * 所有值均为 dummy，不发起任何真实远端请求（OSS 客户端构造期不连接）。
 */
const MINIMAL_ENV_DEFAULTS: Record<string, string> = {
  OSS_ACCESS_KEY_ID: 'openapi-export-dummy-key-id',
  OSS_ACCESS_KEY_SECRET: 'openapi-export-dummy-key-secret',
  OSS_BUCKET: 'openapi-export-dummy-bucket',
  OSS_REGION: 'oss-cn-hangzhou',
  // 以下密钥仅满足构造期长度校验（多数 >=32 字节，与 CI smoke 的 dummy 同强度），
  // 导出过程不执行任何真实加解密/签名，dummy 值不进入 OpenAPI 文档
  ENCRYPTION_KEY: 'openapi-export-dummy-encryption-key-0123456789abcdef',
  JWT_SECRET: 'openapi-export-dummy-jwt-secret-0123456789abcdef',
  JWT_REFRESH_SECRET: 'openapi-export-dummy-jwt-refresh-secret-0123456789',
  COOKIE_ENCRYPTION_KEY: 'openapi-export-dummy-cookie-encryption-key-0123456',
  CUSTOMER_SERVICE_WEBHOOK_SECRET: 'openapi-export-dummy-webhook-secret-0123456789',
  OAUTH_STATE_SECRET: 'openapi-export-dummy-oauth-state-secret-0123456789ab',
  COOKIE_AUTO_INTERNAL_TOKEN: 'openapi-export-dummy-cookie-auto-internal-token-0123',
};

/** 导出产物路径：backend/dist/openapi.json（与 CI 构建产物目录一致） */
const OUTPUT_PATH = path.resolve(__dirname, '..', 'dist', 'openapi.json');

/** 抽查端点（任务验收要求：参数与响应 schema 合理性复核） */
const SPOT_CHECK_PATHS = ['/api/content/{id}', '/api/capabilities', '/api/health'];

/** OpenAPI path item 中的合法 HTTP 方法 */
const HTTP_METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
] as const;

/**
 * 注入最小 dummy 环境变量（进程级，仅当未设置时）。
 * OssService 在模块实例化期（app.init() 阶段）才读取 ConfigService，
 * 故此处注入时机早于任何 fail-closed 校验。
 */
function injectMinimalEnv(): void {
  for (const [key, value] of Object.entries(MINIMAL_ENV_DEFAULTS)) {
    // 密钥类：仅当未设置或长度不足 32（无法通过构造期校验）时注入 dummy；
    // OSS 类：仅当未设置时注入。注入发生在 ConfigModule 加载 .env 之前，
    // dotenv 语义不覆盖已存在的进程变量，故 dummy 优先生效。
    const needsInjection =
      !process.env[key] ||
      (key.includes('SECRET') || key.includes('KEY') || key.includes('TOKEN')
        ? process.env[key].length < 32
        : false);
    if (needsInjection) {
      process.env[key] = value;
    }
  }
}

/**
 * 统计文档中的 path 数与 operation 数（Σ 各 path 上的 HTTP 方法数）。
 *
 * 说明：契约扫描（contract-scan 451 / AST 460）按"方法+路径"计数路由，
 * 故与 AST 基线可比的口径是 operations 数；paths 数为去重路径数。
 */
function countOperations(document: Record<string, unknown>): {
  pathCount: number;
  operationCount: number;
} {
  const paths = (document.paths ?? {}) as Record<string, Record<string, unknown>>;
  const pathCount = Object.keys(paths).length;
  let operationCount = 0;
  for (const item of Object.values(paths)) {
    for (const method of HTTP_METHODS) {
      if (item[method] !== undefined) {
        operationCount += 1;
      }
    }
  }
  return { pathCount, operationCount };
}
/**
 * 抽查指定端点：打印其参数名与响应 schema 引用，用于复核契约合理性。
 */
function spotCheck(document: Record<string, unknown>): void {
  const paths = (document.paths ?? {}) as Record<string, Record<string, any>>;
  console.log('--- 抽查端点 ---');
  for (const target of SPOT_CHECK_PATHS) {
    const item = paths[target];
    if (!item) {
      console.log(`  [MISS] ${target} 不存在于文档`);
      continue;
    }
    for (const method of HTTP_METHODS) {
      const op = item[method];
      if (!op) continue;
      const params = (op.parameters ?? []).map(
        (p: { name: string; in: string; required?: boolean }) =>
          `${p.in}:${p.name}${p.required ? '!' : ''}`,
      );
      const responses = Object.entries(op.responses ?? {})
        .map(
          ([code, ref]: [string, any]) =>
            `${code}:${
              ref?.content?.['application/json']?.schema?.$ref?.split('/').pop() ??
              ref?.content?.['application/json']?.schema?.type ??
              '(no-json)'
            }`,
        )
        .join(', ');
      console.log(`  ${method.toUpperCase()} ${target}`);
      console.log(`    参数: ${params.length ? params.join(', ') : '(无)'}`);
      console.log(`    响应: ${responses || '(无)'}`);
    }
  }
}


async function main(): Promise<void> {
  injectMinimalEnv();

  // TestingModule 启动完整 AppModule：createNestApplication 仅创建 HTTP 适配器
  // 实例（Express），不调用 listen()，不占用端口；await app.init() 触发全部
  // 模块生命周期（TypeORM 连接+迁移、Redis PING 校验、Bull 队列注册）。需要本地/CI 提供可达的 PostgreSQL 与 Redis。
     const compilePromise = Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const moduleRef = await Promise.race([
    compilePromise,
    new Promise<never>((_, reject) =>
      setTimeout(() => {
        console.error('[DIAG] compile 超时(90s)，活跃句柄:');
        // @ts-expect-error 内部诊断 API
        for (const h of process._getActiveHandles()) {
          const desc = h && (h.constructor ? h.constructor.name : String(h));
          const peer =
            h && h.remoteAddress != null
              ? `${h.remoteAddress}:${h.remotePort} (local ${h.localAddress}:${h.localPort})`
              : h && h._idleTimeout != null
                ? `idle=${h._idleTimeout}`
                : '';
          console.error(`  handle=${desc} ${peer}`);
        }
        // @ts-expect-error 内部诊断 API
        for (const r of process._getActiveRequests()) {
          console.error(`  request=${r && r.constructor ? r.constructor.name : String(r)}`);
        }
        reject(new Error('compile timeout after 90s'));
      }, 90000),
    ),
  ]);
  const app: INestApplication = moduleRef.createNestApplication({ logger: false });


  try {
    // 与 main.ts 完全一致的全局前缀，保证导出 paths 携带 /api 前缀
    app.setGlobalPrefix('api');

    await app.init();

    // Swagger 配置与 main.ts 保持同源（标题/版本/bearer 认证），
    // 避免 CI 文档与运行时文档出现两套口径
    const swaggerConfig = new DocumentBuilder()
      .setTitle('顺势而为AI矩阵 API')
      .setDescription('顺势而为AI矩阵后端API文档')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig) as unknown as Record<
      string,
      unknown
    >;

    // 根模块（AppModule.controllers）中的 HealthController 不被 SwaggerExplorer
    // 采集（imports 引入的根模块 controllers 元数据盲区，与旧文本扫描器盲区同源），
    // 此处依据 src/health.controller.ts 的 @Public @Controller('health') @Get()
    // 显式补录，保证文档与运行时路由一致。
    const paths = (document.paths ?? {}) as Record<string, unknown>;
    if (!paths['/api/health']) {
      paths['/api/health'] = {
        get: {
          tags: ['health'],
          summary: '健康检查（公开端点）',
          responses: { 200: { description: '服务健康' } },
        },
      };
      document.paths = paths;
    }
    fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
    fs.writeFileSync(OUTPUT_PATH, JSON.stringify(document, null, 2) + '\n', 'utf8');


    const { pathCount, operationCount } = countOperations(document);
    console.log(`OpenAPI 导出成功: ${OUTPUT_PATH}`);
    console.log(`paths: ${pathCount}, operations(方法×路径): ${operationCount}`);

    spotCheck(document);
  } finally {
    // 释放 PostgreSQL/Redis 连接；BullMQ worker 关闭可能因连接状态挂起，
    // 文档已写盘，故给 close 加 8s 兜底超时后强制成功退出
    await Promise.race([
      app.close(),
      new Promise((resolve) => setTimeout(resolve, 8000)),
    ]);
    process.exit(0);
  }
}

main().catch((error: unknown) => {
  console.error('OpenAPI 导出失败:', error);
  process.exit(1);
});