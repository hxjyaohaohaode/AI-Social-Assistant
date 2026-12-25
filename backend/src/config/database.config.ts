import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSourceOptions } from 'typeorm';

/**
 * PostgreSQL 数据源共享配置
 *
 * 设计意图：
 *   提供单一事实源（Single Source of Truth），让运行时（TypeOrmModule.forRootAsync）
 *   与 TypeORM CLI（data-source.ts）共用同一份配置逻辑，避免双重 schema 管理冲突。
 *
 * 信息时效：截至 2026-07-30
 * 依据：
 *   - TypeORM 0.3.20 DataSourceOptions（https://typeorm.io/docs/data-source-options/）
 *   - node-postgres 8.22.0（https://node-postgres.com/）
 *   - @nestjs/typeorm 11.x（https://docs.nestjs.com/techniques/database）
 *
 * 强约束：
 *   1. 全环境 PostgreSQL（开发/测试/生产），通过 DATABASE_URL 配置
 *   2. 缺失 DATABASE_URL 时启动即失败（fail-closed），不回退 SQLite
 *   3. synchronize: false 全环境（避免自动改表覆盖迁移）
 *   4. migrationsRun: true 全环境（启动自动应用未执行迁移）
 */

/**
 * 实体文件 glob 路径（与 src 目录结构对齐）
 *
 * 四处实体分布：
 *   - src/database/entities 下：核心领域（用户/角色/权限/资产/通知）
 *   - src/common/entities 下：横切关注点（审计日志/回收站）
 *   - src/common/fallback 下：兜底矩阵事件（fallback_events，Task 3.1）
 *   - src/modules 各业务模块的 entities 子目录或内联 entity 文件
 */
const ENTITY_GLOBS = [
  __dirname + '/../database/entities/*.entity{.ts,.js}',
  __dirname + '/../common/entities/*.entity{.ts,.js}',
  __dirname + '/../common/fallback/*.entity{.ts,.js}',
  __dirname + '/../modules/**/*.entity{.ts,.js}',
];

/**
 * 迁移文件 glob 路径
 */
const MIGRATION_GLOBS = [__dirname + '/../database/migrations/*{.ts,.js}'];

/**
 * 解析 DB_LOGGING 环境变量为 TypeORM logging 配置
 *
 * 支持格式：
 *   - 'true' / '1' / 'all'  → 全部 SQL 日志
 *   - 'false' / '0' / ''    → 关闭（默认）
 *   - 'error,warn'          → 仅错误与警告（生产推荐）
 *
 * @param raw 环境变量原始值
 * @returns TypeORM logging 配置
 */
function parseDbLogging(raw: string | undefined): boolean | string[] {
  const value = (raw ?? 'false').trim().toLowerCase();
  if (value === '' || value === 'false' || value === '0') {
    return false;
  }
  if (value === 'true' || value === '1' || value === 'all') {
    return true;
  }
  // 逗号分隔的日志级别列表
  const levels = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => ['query', 'error', 'warn', 'info', 'log', 'migration', 'schema'].includes(item));
  return levels.length > 0 ? levels : false;
}

/**
 * 构造 PostgreSQL DataSourceOptions（共享逻辑）
 *
 * 被 database.config.ts（运行时）与 data-source.ts（CLI）共同调用，
 * 保证配置一致性。任何字段变更只需修改此函数。
 *
 * @param databaseUrl PostgreSQL 连接字符串（必填）
 * @param dbLogging DB_LOGGING 环境变量值
 * @param dbSsl DB_SSL 环境变量值
 */
export function buildPostgresOptions(
  databaseUrl: string,
  dbLogging: string | undefined,
  dbSsl: string | undefined,
): DataSourceOptions {
  const sslEnabled = (dbSsl ?? 'false').trim().toLowerCase() === 'true';
  return {
    type: 'postgres',
    url: databaseUrl,
    synchronize: false,
    migrationsRun: true,
    logging: parseDbLogging(dbLogging),
    entities: ENTITY_GLOBS,
    migrations: MIGRATION_GLOBS,
    ssl: sslEnabled ? { rejectUnauthorized: false } : false,
    retryAttempts: 3,
    retryDelay: 3000,
    // 单事务模式：所有迁移在单事务内执行，失败自动回滚
    migrationsTransactionMode: 'all',
  } as DataSourceOptions;
}

/**
 * 读取并校验 DATABASE_URL
 *
 * fail-closed 策略：
 *   - DATABASE_URL 缺失或为空 → 抛错，应用拒绝启动
 *   - 不允许回退到 SQLite 或任何默认值
 *
 * @param configService NestJS ConfigService（运行时）或 undefined（CLI 直接读 process.env）
 */
function requireDatabaseUrl(configService?: ConfigService): string {
  const url = configService?.get<string>('DATABASE_URL') ?? process.env.DATABASE_URL;
  if (!url || url.trim().length === 0) {
    const msg =
      'DATABASE_URL is required (PostgreSQL connection string, e.g. postgresql://user:pass@host:5432/dbname). ' +
      'Application refuses to start without a valid PostgreSQL connection (fail-closed).';
    throw new Error(msg);
  }
  return url.trim();
}

/**
 * NestJS TypeOrmModule 运行时配置工厂
 *
 * 用法：
 *   TypeOrmModule.forRootAsync({ useFactory: getDatabaseConfig, inject: [ConfigService] })
 */
export const getDatabaseConfig = (configService: ConfigService): TypeOrmModuleOptions => {
  const url = requireDatabaseUrl(configService);
  return buildPostgresOptions(
    url,
    configService.get<string>('DB_LOGGING'),
    configService.get<string>('DB_SSL'),
  );
};
