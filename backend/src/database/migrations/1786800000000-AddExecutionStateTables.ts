import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Task 3.5: 新增执行态持久化两张表 pending_executions / workflow_executions
 *
 * 与实体逐字段对齐（synchronize:false，禁止自动生成）：
 *   - src/modules/sprite-assistant/entities/pending-execution.entity.ts
 *   - src/modules/sprite-assistant/entities/workflow-execution.entity.ts
 *
 * simple-json 列在 PostgreSQL 落为 text（与既有 sprite_workflows.nodes 同风格）。
 * down 为完整回滚：删索引 → 删唯一约束 → 删表。
 *
 * 信息时效：截至 2026-08-14
 */
export class AddExecutionStateTables1786800000000 implements MigrationInterface {
    name = 'AddExecutionStateTables1786800000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "pending_executions" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "execution_id" character varying NOT NULL, "owner_user_id" character varying NOT NULL, "tool_name" character varying NOT NULL, "invocation_payload" text NOT NULL, "context_payload" text NOT NULL, "reason" text NOT NULL, "status" character varying NOT NULL DEFAULT 'pending', "expire_at" TIMESTAMP NOT NULL, "version" integer NOT NULL DEFAULT 1, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_pe_execution_id" UNIQUE ("execution_id"), CONSTRAINT "PK_pending_executions_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_pe_owner_status" ON "pending_executions" ("owner_user_id", "status") `);
        await queryRunner.query(`CREATE INDEX "IDX_pe_status_expire" ON "pending_executions" ("status", "expire_at") `);

        await queryRunner.query(`CREATE TABLE "workflow_executions" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "execution_id" character varying NOT NULL, "owner_user_id" character varying NOT NULL, "graph" text NOT NULL, "node_statuses" text NOT NULL, "node_results" text NOT NULL, "shared_state" text NOT NULL, "current_node" character varying, "status" character varying NOT NULL DEFAULT 'running', "error_message" text, "started_at" character varying NOT NULL, "completed_at" character varying, "expire_at" TIMESTAMP NOT NULL, "version" integer NOT NULL DEFAULT 1, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_we_execution_id" UNIQUE ("execution_id"), CONSTRAINT "PK_workflow_executions_id" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_we_owner_status" ON "workflow_executions" ("owner_user_id", "status") `);
        await queryRunner.query(`CREATE INDEX "IDX_we_status_expire" ON "workflow_executions" ("status", "expire_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "IDX_we_status_expire"`);
        await queryRunner.query(`DROP INDEX "IDX_we_owner_status"`);
        await queryRunner.query(`DROP TABLE "workflow_executions"`);
        await queryRunner.query(`DROP INDEX "IDX_pe_status_expire"`);
        await queryRunner.query(`DROP INDEX "IDX_pe_owner_status"`);
        await queryRunner.query(`DROP TABLE "pending_executions"`);
    }

}