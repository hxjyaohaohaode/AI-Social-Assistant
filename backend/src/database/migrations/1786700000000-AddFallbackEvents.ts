import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Task 3.1: 新增统一兜底事件表 fallback_events
 *
 * 与实体 src/common/fallback/fallback-event.entity.ts 逐字段对齐（synchronize:false，禁止自动生成）。
 * down 为完整回滚：删索引 → 删表。
 *
 * 信息时效：截至 2026-08-14
 */
export class AddFallbackEvents1786700000000 implements MigrationInterface {
    name = 'AddFallbackEvents1786700000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "fallback_events" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "layer" character varying NOT NULL, "channel" character varying NOT NULL, "fallback_channel" character varying, "reason" character varying NOT NULL, "status" character varying NOT NULL, "resource_id" character varying, "trace_id" character varying, "started_at" TIMESTAMP NOT NULL, "recovered_at" TIMESTAMP, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_fallback_events_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_fe_layer_created_at" ON "fallback_events" ("layer", "created_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_fe_resource_id" ON "fallback_events" ("resource_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_fe_status" ON "fallback_events" ("status") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "IDX_fe_status"`);
        await queryRunner.query(`DROP INDEX "IDX_fe_resource_id"`);
        await queryRunner.query(`DROP INDEX "IDX_fe_layer_created_at"`);
        await queryRunner.query(`DROP TABLE "fallback_events"`);
    }

}
