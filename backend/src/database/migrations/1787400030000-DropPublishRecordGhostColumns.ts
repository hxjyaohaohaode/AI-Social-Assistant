import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 清除 publish_records 幽灵双列（2026-08-22 独立复审 D-1）。
 *
 * 背景：InitialSchema 同时创建了
 *   - "content_id" varchar / "account_id" varchar（业务实际读写列）
 *   - "contentId" uuid   / "accountId" uuid  （synchronize 时代残留，FK 所在）
 * 关系装饰器 join 指向永不写入的 uuid 列 → 发布列表 contentTitle/accountName
 * 恒为空串。本迁移删除 uuid 幽灵列及其外键；实体同步移除 @ManyToOne 关系，
 * 列表标题/账号名改由显式 ::text join 提供（见 PublishService.getRecords）。
 */
export class DropPublishRecordGhostColumns1787400030000 implements MigrationInterface {
  name = 'DropPublishRecordGhostColumns1787400030000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 删除落在幽灵列上的外键（约束名由 ORM 生成，经 pg_constraint 实测确认；
    // IF EXISTS 保证幂等，不同环境若名称不同需先查询后补充）
    for (const fk of ['FK_0e55c6a5eb2969ba78ddfce307c', 'FK_b92e7a43f47cf3b0be362e7d336']) {
      await queryRunner.query(`ALTER TABLE "publish_records" DROP CONSTRAINT IF EXISTS "${fk}"`);
    }
    // 兜底：仍残留指向幽灵列的外键则按列动态清除
    await queryRunner.query(`
      DO $$
      DECLARE fk record;
      BEGIN
        FOR fk IN
          SELECT c.conname
          FROM pg_constraint c
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
          WHERE c.conrelid = 'publish_records'::regclass
            AND c.contype = 'f'
            AND a.attname IN ('contentId', 'accountId')
        LOOP
          EXECUTE format('ALTER TABLE publish_records DROP CONSTRAINT IF EXISTS %I', fk.conname);
        END LOOP;
      END $$;
    `);
    await queryRunner.query(`ALTER TABLE "publish_records" DROP COLUMN IF EXISTS "contentId"`);
    await queryRunner.query(`ALTER TABLE "publish_records" DROP COLUMN IF EXISTS "accountId"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 与 InitialSchema 一致地恢复列和外键，支持继续回滚至空库。
    await queryRunner.query(`ALTER TABLE "publish_records" ADD COLUMN IF NOT EXISTS "contentId" uuid`);
    await queryRunner.query(`ALTER TABLE "publish_records" ADD COLUMN IF NOT EXISTS "accountId" uuid`);
    await queryRunner.query(`ALTER TABLE "publish_records" ADD CONSTRAINT "FK_0e55c6a5eb2969ba78ddfce307c" FOREIGN KEY ("contentId") REFERENCES "contents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "publish_records" ADD CONSTRAINT "FK_b92e7a43f47cf3b0be362e7d336" FOREIGN KEY ("accountId") REFERENCES "platform_accounts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
  }
}
