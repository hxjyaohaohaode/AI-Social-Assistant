import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 补建 sprite_agent_tasks 表（2026-08-23 全库漂移审计发现表缺失）。
 *
 * 背景：AgentTaskEntity（src/modules/sprite-assistant/agent-trigger/agent-task.entity.ts）
 * 声明了 @Entity('sprite_agent_tasks') 且 AgentTriggerService / AgentTriggerProcessor
 * 通过 TypeOrmModule.forFeature 真实读写该表；但 InitialSchema 未包含它，
 * 数据库中表不存在。当前 AgentTriggerModule 尚未被任何模块 import（未挂载），
 * 运行时暂不触发；本迁移为幂等防御性建表，避免模块挂载后首查即
 * QueryFailedError (relation "sprite_agent_tasks" does not exist)。
 *
 * 列定义与实体逐列对齐（含三个 @Index）；CREATE TABLE IF NOT EXISTS 保证幂等。
 */
export class CreateSpriteAgentTasks1787400050000 implements MigrationInterface {
  name = 'CreateSpriteAgentTasks1787400050000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "sprite_agent_tasks" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" character varying NOT NULL,
        "trigger_event" character varying NOT NULL,
        "task_type" character varying NOT NULL,
        "source_module" character varying NOT NULL,
        "payload" text NOT NULL,
        "status" character varying NOT NULL DEFAULT 'pending',
        "result" text,
        "error_message" text,
        "dedupe_key" character varying,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sprite_agent_tasks_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_agent_task_owner_status" ON "sprite_agent_tasks" ("owner_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_agent_task_event_created" ON "sprite_agent_tasks" ("trigger_event", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_agent_task_dedupe_key" ON "sprite_agent_tasks" ("dedupe_key")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "sprite_agent_tasks"`);
  }
}
