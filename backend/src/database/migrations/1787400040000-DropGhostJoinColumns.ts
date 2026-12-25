import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 系统性清剿 InitialSchema 遗留的幽灵驼峰 join 列（2026-08-23 全库漂移审计）。
 *
 * 背景：InitialSchema 由 synchronize 时代实体生成，凡实体同时声明
 *   - 显式 @Column({name:'xxx_id'})（业务实际读写列）
 *   - 无 @JoinColumn 的 @ManyToOne 关系（默认策略生成 "xxxId" 驼峰 join 列）
 * 的表均产生双列并存。数据只写入蛇形列，驼峰列恒为 NULL，但 FK 错误地建在
 * 其上（形同虚设）。与 publish_records 先例（迁移 1787400030000）同模式。
 *
 * 处置（对齐先例）：删除 8 个幽灵列及其外键；实体同步移除指向它们的
 * @ManyToOne 关系装饰器。因业务列均为 varchar 而引用目标主键为 uuid，
 * 不允许将关系改指蛇形列（uuid = varchar 运算符缺失会运行时报错）；
 * 关联查询一律由应用层显式 ::text join 完成。
 *
 * 幂等性：FK 按列动态探测删除（DO $$ 块），DROP COLUMN IF EXISTS 兜底。
 */
const GHOST_COLUMNS: Array<{ table: string; column: string }> = [
  { table: 'collected_contents', column: 'taskId' },
  { table: 'notifications', column: 'userId' },
  { table: 'platform_accounts', column: 'groupId' },
  { table: 'platform_accounts', column: 'creatorId' },
  { table: 'content_versions', column: 'contentId' },
  { table: 'content_versions', column: 'creatorId' },
  { table: 'content_reviews', column: 'contentId' },
  { table: 'content_reviews', column: 'reviewerId' },
];

export class DropGhostJoinColumns1787400040000 implements MigrationInterface {
  name = 'DropGhostJoinColumns1787400040000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const { table } of GHOST_COLUMNS) {
      // 动态清除落在该表幽灵列上的外键（约束名由 ORM 生成、各环境可能不同）
      const cols = GHOST_COLUMNS.filter((g) => g.table === table).map((g) => `'${g.column}'`).join(', ');
      await queryRunner.query(`
        DO $$
        DECLARE fk record;
        BEGIN
          IF to_regclass('${table}') IS NULL THEN RETURN; END IF;
          FOR fk IN
            SELECT c.conname
            FROM pg_constraint c
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
            WHERE c.conrelid = '${table}'::regclass
              AND c.contype = 'f'
              AND a.attname IN (${cols})
          LOOP
            EXECUTE format('ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS %I', fk.conname);
          END LOOP;
        END $$;
      `);
    }
    for (const { table, column } of GHOST_COLUMNS) {
      await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN IF EXISTS "${column}"`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 幽灵列从未承载业务数据，回滚仅恢复空列结构（FK 不重建——它们本就形同虚设）
    for (const { table, column } of GHOST_COLUMNS) {
      await queryRunner.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${column}" uuid`);
    }
  }
}
