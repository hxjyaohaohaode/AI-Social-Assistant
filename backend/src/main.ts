import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger, INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import helmet from 'helmet';
import compression = require('compression');
import { AppModule } from './app.module';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { PermissionEntity } from './database/entities/permission.entity';
import { secretsBootstrap } from './bootstrap/secrets.bootstrap';
import { superAdminBootstrap } from './bootstrap/super-admin.bootstrap';

/**
 * 启动时种子数据初始化。
 *
 * 仅种子权限目录与预定义角色(由 roles.seed.ts 提供),不再创建任何固定账号。
 * 超管账号由 superAdminBootstrap 通过 BOOTSTRAP_SUPER_ADMIN_* 环境变量引导创建。
 */
async function seedDatabase(app: INestApplication) {
  const logger = new Logger('Seed');
  try {
    const permissionRepo = app.get(getRepositoryToken(PermissionEntity));

    // 种子权限目录与预定义角色（2026-08-23 P2：seedRoles 改为幂等 upsert，
    // 每次启动执行——存量环境重启后即可获得新增权限码，不再依赖"表空才种"）
    const permCount = await permissionRepo.count();
    {
      const { seedRoles } = await import('./database/seeds/roles.seed');
      const ds = app.get(DataSource);
      await seedRoles(ds);
      logger.log(permCount === 0 ? '已种子权限目录和预定义角色' : '权限/角色种子校验完成（幂等 upsert）');
    }
  } catch (error) {
    logger.warn(`种子数据初始化跳过: ${(error as Error).message}`);
  }
}

/**
 * 构造 CORS origin 校验函数（P1-07.1）。
 *
 * 设计意图：
 *   - 生产环境：从 CORS_ALLOWED_ORIGINS 读取逗号分隔白名单，禁止 '*'，
 *     缺失或仅含 '*' 时启动失败（fail-closed），避免反射任意 origin
 *   - 开发环境：允许 http://localhost:* 与 http://127.0.0.1:* 任意端口，便于本地联调
 *
 * 安全特性：
 *   1. 生产环境显式白名单，绝不反射任意 origin
 *   2. '*' 即使被配置也会被过滤（白名单为空则启动失败）
 *   3. 配合 credentials: true 使用，支持 httpOnly cookie 跨域
 *
 * 返回值为 NestJS enableCors 接受的 origin 配置（函数形式）。
 *
 * 信息时效：截至 2026-07-30
 * 依据：NestJS CORS https://docs.nestjs.com/security/cors
 *       MDN CORS https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS
 */
function buildCorsOriginVerifier(
  isProduction: boolean,
): (
  origin: string | undefined,
  callback: (err: Error | null, ok?: boolean) => void,
) => void {
  if (isProduction) {
    const raw = (process.env.CORS_ALLOWED_ORIGINS ?? '').trim();
    if (!raw) {
      // fail-closed：生产环境缺失白名单即拒绝启动，避免回退到允许任意 origin
      throw new Error(
        'CORS_ALLOWED_ORIGINS is required in production (fail-closed). ' +
          'Provide a comma-separated list of allowed origins, e.g. https://app.example.com. ' +
          '"*" is forbidden.',
      );
    }
    // 解析白名单：逗号分隔、去空格、过滤空值与 '*'
    const allowedOrigins = raw
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o.length > 0 && o !== '*');
    if (allowedOrigins.length === 0) {
      throw new Error(
        'CORS_ALLOWED_ORIGINS must contain at least one explicit origin (not "*") in production.',
      );
    }
    const allowedSet = new Set(allowedOrigins);
    return (origin, callback) => {
      // 无 origin 头表示同源请求或非浏览器请求（curl/server-to-server），予以放行
      if (!origin || allowedSet.has(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`CORS origin not allowed: ${origin}`), false);
      }
    };
  }

  // 开发环境：允许 localhost/127.0.0.1 任意端口（便于本地前端联调）
  const localOriginRegex = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
  return (origin, callback) => {
    if (!origin || localOriginRegex.test(origin)) {
      callback(null, true);
    } else {
      // 非本地 origin 静默拒绝（不发 CORS 头），但不抛错避免污染日志
      callback(null, false);
    }
  };
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  // rawBody: true — P0-07 Webhook 签名校验需要原始请求体（HMAC-SHA256 over ${timestamp}.${rawBody}）
  // 文档：https://docs.nestjs.com/faq/raw-body
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const isProduction = process.env.NODE_ENV === 'production';

  // trust proxy（P1 限流与代理修复）：
  //   仅当本服务部署在【单层反向代理】(如 Nginx / Render / 一层 LB) 之后时启用，
  //   让 Express 从 X-Forwarded-For 取真实客户端 IP。
  //   ⚠️ 若直接暴露公网或多层代理链，请勿照抄该值：
  //     - 直连部署应设为 false（默认），否则客户端可伪造 X-Forwarded-For 绕过限流
  //     - 多层代理应设为具体跳数或受信代理 IP 列表
  //   该值影响 throttle.guard.ts 的 getTracker（IP 维度限流桶）与审计日志记录的 IP。
  app.set('trust proxy', 1);

  app.enableShutdownHooks();

  process.on('uncaughtException', (error: Error, origin: string) => {
    logger.error(`未捕获异常 [${origin}]: ${error.message}`, error.stack);
  });

  process.on('unhandledRejection', (reason: unknown) => {
    const errMessage = reason instanceof Error ? reason.message : String(reason);
    const errStack = reason instanceof Error ? reason.stack : undefined;
    logger.error(`未处理的Promise拒绝: ${errMessage}`, errStack);
  });

  process.on('SIGTERM', () => {
    logger.log('收到SIGTERM信号，正在优雅关闭...');
    app.close().then(() => process.exit(0));
  });

  process.on('SIGINT', () => {
    logger.log('收到SIGINT信号，正在优雅关闭...');
    app.close().then(() => process.exit(0));
  });

  // 生产环境启用 helmet 安全头：防 XSS、点击劫持、MIME 嗅探等
  // CSP（2026-08-23 P2 收紧）：生产无 Swagger UI，API-only 无内联脚本/样式需求，
  //   移除 'unsafe-inline'（'unsafe-eval' 从未启用），降低注入型攻击面
  if (isProduction) {
    app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'"],
            imgSrc: ["'self'", 'data:', 'blob:'],
          },
        },
        crossOriginEmbedderPolicy: false,
      }),
    );
    // gzip 压缩：减小响应体积，降低 Render 免费计划的带宽消耗
    app.use(compression());
  }

  // CORS 配置（P1-07.1）：
  //   - 生产环境：仅允许 CORS_ALLOWED_ORIGINS 白名单中的 origin，禁止 '*'，缺失即启动失败
  //   - 开发环境：允许 http://localhost:* 与 http://127.0.0.1:* 任意端口
  //   - credentials: true 配合 httpOnly cookie（P1-08 前端 credentials: 'include'）
  app.enableCors({
    origin: buildCorsOriginVerifier(isProduction),
    credentials: true,
  });

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // 异常过滤：仅由 AppModule 中 APP_FILTER 注册的 GlobalExceptionFilter 统一处理
  // （2026-08-23 P2 去重：main.ts 不再重复注册全局过滤器/拦截器，
  //   AuditLogInterceptor 的 APP_INTERCEPTOR 版本具备完整 DI，此处旧实例为死代码）
  app.useGlobalInterceptors(
    new LoggingInterceptor(),
    new TransformInterceptor(),
  );

  // Swagger UI 与 JSON 端点仅在非生产环境暴露（P1-07.2）
  // 生产环境不注册任何 Swagger 路由，/api/docs 与 /api/docs-json 自动返回 404
  // 设计意图：避免生产环境泄露 API 结构（端点、参数、DTO 形状），降低攻击面
  if (!isProduction) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('顺势而为AI矩阵 API')
      .setDescription('顺势而为AI矩阵后端API文档')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  // 启动时凭据文件扫描（P2-02）：检测工作目录下的 *.token/*.jwt/token.txt 等凭据文件并日志告警
  await secretsBootstrap();

  await seedDatabase(app);

  // 启动时超管引导（P0-03）：通过 BOOTSTRAP_SUPER_ADMIN_* 环境变量创建唯一超管，
  // 依赖 seedDatabase 已种子 super_admin 角色；生产环境缺失变量或密码强度不足将抛错退出
  await superAdminBootstrap(app);

  // 端口从环境变量读取：Render 自动注入 PORT，本地默认 3002（避开 3001 占用）
  const port = process.env.PORT || 3002;
  await app.listen(port);
  logger.log(`应用启动成功，监听端口: ${port}`);
  // Swagger 文档地址仅在非生产环境打印（生产环境未注册路由）
  if (!isProduction) {
    logger.log(`Swagger文档: http://localhost:${port}/api/docs`);
  }
}

bootstrap().catch((error: unknown) => {
  const cause = error instanceof Error ? error : new Error(String(error));
  new Logger('Bootstrap').error(`启动失败: ${cause.message}`, cause.stack);
  process.exit(1);
});