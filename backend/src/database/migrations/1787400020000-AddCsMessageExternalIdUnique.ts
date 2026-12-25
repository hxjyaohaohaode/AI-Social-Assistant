import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 客服消息幂等唯一索引（2026-08-23 P2）。
 *
 * 背景：cs_messages2.external_message_id 用于 webhook 消息幂等去重，
 * 但此前仅有普通索引，并发重推可产生重复行。本迁移升级为部分唯一索引
 * （仅约束非空值；outbound/历史消息 external_message_id 为 NULL 不受影响）。
 *
 * 存量冲突数据处理（先查后清）：up() 先将同 external_message_id 的重复行中
 * 较晚插入者（created_at 较新）的 external_message_id 置为 NULL——保留消息
 * 本体与审计，仅放弃重复的幂等键；随后创建唯一索引。
 */
export class AddCsMessageExternalIdUnique1787400020000 implements MigrationInterface {
  name = 'AddCsMessageExternalIdUnique1787400020000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1) 存量重复幂等键清洗：每组重复仅保留最早一条，其余置 NULL
    await queryRunner.query(
      `WITH ranked AS (
         SELECT "id",
                ROW_NUMBER() OVER (
                  PARTITION BY "external_message_id"
                  ORDER BY "created_at" ASC, "id" ASC
                ) AS rn
         FROM "cs_messages2"
         WHERE "external_message_id" IS NOT NULL
       )
       UPDATE "cs_messages2" SET "external_message_id" = NULL
       FROM "ranked"
       WHERE "cs_messages2"."id" = "ranked"."id" AND "ranked"."rn" > 1`,
    );
    // 2) 部分唯一索引：并发 webhook 重推由数据库层兜底幂等
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cs_messages2_external_message_id"
       ON "cs_messages2" ("external_message_id")
       WHERE "external_message_id" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_cs_messages2_external_message_id"`);
    // 注意：down 无法恢复被置 NULL 的重复幂等键（已在 up 中清洗），如需恢复请从备份回填
  }
}
