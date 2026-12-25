import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Task 2.3: 新增前端性能指标两张表
 *   - metrics_route_performance（路由加载 / API 耗时，一行一条）
 *   - metrics_web_vitals（LCP/FID/CLS/FCP/TTFB/INP，一行一条）
 *
 * 与实体 src/modules/metrics/entities/*.entity.ts 逐字段对齐
 * （synchronize:false，禁止自动生成）。down 为完整回滚：删索引 → 删表。
 *
 * bigint：client_timestamp 用 bigint（epoch ms 在 2038 年后才超 int32，
 * PostgreSQL int4 最大 2147483647 < 1699999999999，必须 bigint）。
 *
 * 信息时效：截至 2026-08-14
 */
export class AddMetricsTables1786702000000 implements MigrationInterface {
    name = 'AddMetricsTables1786702000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "metrics_route_performance" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "metric_type" character varying(16) NOT NULL, "pathname" character varying(512), "url" character varying(1024), "method" character varying(10), "status" integer, "duration_ms" double precision NOT NULL, "exceeded" boolean NOT NULL, "client_timestamp" bigint NOT NULL, "user_agent" character varying(512) NOT NULL, "reported_by" character varying(36), "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_metrics_route_performance" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_mrp_type_created_at" ON "metrics_route_performance" ("metric_type", "created_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_mrp_pathname" ON "metrics_route_performance" ("pathname") `);
        await queryRunner.query(`CREATE INDEX "IDX_mrp_reported_by" ON "metrics_route_performance" ("reported_by") `);
        await queryRunner.query(`CREATE INDEX "IDX_mrp_created_at" ON "metrics_route_performance" ("created_at") `);
        await queryRunner.query(`CREATE TABLE "metrics_web_vitals" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying(8) NOT NULL, "value" double precision NOT NULL, "rating" character varying(24) NOT NULL, "metric_id" character varying(64) NOT NULL, "pathname" character varying(512) NOT NULL, "viewport_width" integer, "viewport_height" integer, "client_timestamp" bigint NOT NULL, "user_agent" character varying(512) NOT NULL, "reported_by" character varying(36), "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_metrics_web_vitals" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_mwv_name_created_at" ON "metrics_web_vitals" ("name", "created_at") `);
        await queryRunner.query(`CREATE INDEX "IDX_mwv_pathname" ON "metrics_web_vitals" ("pathname") `);
        await queryRunner.query(`CREATE INDEX "IDX_mwv_created_at" ON "metrics_web_vitals" ("created_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "IDX_mwv_created_at"`);
        await queryRunner.query(`DROP INDEX "IDX_mwv_pathname"`);
        await queryRunner.query(`DROP INDEX "IDX_mwv_name_created_at"`);
        await queryRunner.query(`DROP TABLE "metrics_web_vitals"`);
        await queryRunner.query(`DROP INDEX "IDX_mrp_created_at"`);
        await queryRunner.query(`DROP INDEX "IDX_mrp_reported_by"`);
        await queryRunner.query(`DROP INDEX "IDX_mrp_pathname"`);
        await queryRunner.query(`DROP INDEX "IDX_mrp_type_created_at"`);
        await queryRunner.query(`DROP TABLE "metrics_route_performance"`);
    }

}
