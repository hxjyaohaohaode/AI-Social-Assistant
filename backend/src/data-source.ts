import { DataSource } from 'typeorm';
import { config } from 'dotenv';
import { buildPostgresOptions } from './config/database.config';

config();

/**
 * TypeORM CLI 数据源配置
 *
 * 设计意图：
 *   与 src/config/database.config.ts 共享 buildPostgresOptions，确保实体路径、迁移路径、
 *   url、ssl、synchronize 等字段与运行时配置完全一致。
 *
 *   唯一差异：migrationsRun 在 CLI 模式下设为 false（TypeORM 官方推荐）。
 *   原因：CLI 命令（migration:generate / migration:run / migration:revert）本身会显式
 *   控制迁移执行；若 DataSource 初始化时也自动跑迁移，会导致 migration:generate 在
 *   已应用最新迁移的库上得到 NoChangesFound，无法生成新迁移。
 *
 *   migration:run 仍会正常执行迁移，因为它显式调用，不受 migrationsRun 配置影响。
 *
 * 信息时效：截至 2026-07-30
 * 依据：https://typeorm.io/docs/migrations/setup/#migrationsrun
 *
 * 注意：
 *   - DATABASE_URL 缺失时，buildPostgresOptions 内部抛错（fail-closed）
 *   - CLI 操作（migration:generate/run/revert）必须先设置 DATABASE_URL 环境变量
 *   - 本文件不影响应用运行时配置（运行时由 TypeOrmModule.forRootAsync 加载）
 */
const options = buildPostgresOptions(
  process.env.DATABASE_URL ?? '',
  process.env.DB_LOGGING,
  process.env.DB_SSL,
);

export default new DataSource({
  ...options,
  // CLI 模式覆盖：由命令显式控制迁移执行，避免初始化时自动跑迁移
  migrationsRun: false,
});
