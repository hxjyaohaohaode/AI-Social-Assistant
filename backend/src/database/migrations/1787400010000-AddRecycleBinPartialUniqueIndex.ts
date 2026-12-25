import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 回收站并发防护（2026-08-23 P2 TOCTOU 修复）。
 *
 * 背景：RecycleBinService.softDelete 先 SELECT 后 INSERT，两个并发请求
 * 可同时通过"不存在 in_recycle_bin 记录"检查，导致同一实体产生两条
 * 在站记录（TOCTOU）。本迁移为 (entity_type, entity_id) 建部分唯一索引
 * （仅约束 status='in_recycle_bin' 行），由数据库层兜底防重。
 *
 * 注意：若存量数据已存在同 (entity_type, entity_id) 的多条在站记录，
 * 本迁移将创建索引失败——需先人工合并/清理重复行后重跑。
 */
export class AddRecycleBinPartialUniqueIndex1787400010000 implements MigrationInterface {
  name = 'AddRecycleBinPartialUniqueIndex1787400010000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_recycle_bin_entity_in_bin"
       ON "recycle_bin" ("entity_type", "entity_id")
       WHERE "status" = 'in_recycle_bin'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_recycle_bin_entity_in_bin"`);
  }
}
