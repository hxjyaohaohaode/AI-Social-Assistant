import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 修正 content_stats.content_id 列类型（2026-08-22 运行时发现）。
 *
 * 背景：全库其余表的 content_id 均为 varchar（含实体声明 varchar unique），
 * 仅 content_stats 实际建列为 uuid（历史 synchronize 残留），导致：
 *   - GET /api/dashboard/trends → 500 "操作符不存在: uuid = character varying"
 *   - GET /api/export/dashboard 同链路 500
 * 统一转换为 varchar 与全库口径一致；uuid→text 转换无损。
 */
export class FixContentStatsContentType1787400001000 implements MigrationInterface {
  name = 'FixContentStatsContentType1787400001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1) 删除指向 contents.id(uuid) 的物理外键：全库其余表的 content_id
    //    均为松散 varchar 引用（无 FK），此处对齐口径，引用完整性由应用层保证；
    // 2) 转型 uuid → varchar（::text 无损）。
    await queryRunner.query(
      `ALTER TABLE "content_stats" DROP CONSTRAINT IF EXISTS "FK_b3aec74cf31ed78461255c8f5a7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_stats" ALTER COLUMN "content_id" TYPE varchar USING "content_id"::text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 回滚要求合法 UUID 且引用仍存在，任一校验失败由迁移事务回滚。
    await queryRunner.query(
      `ALTER TABLE "content_stats" ALTER COLUMN "content_id" TYPE uuid USING "content_id"::uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "content_stats" ADD CONSTRAINT "FK_b3aec74cf31ed78461255c8f5a7"
       FOREIGN KEY ("content_id") REFERENCES "contents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }
}
