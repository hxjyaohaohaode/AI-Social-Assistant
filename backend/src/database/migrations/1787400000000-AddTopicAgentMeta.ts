import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 补齐 topics.agent_meta 列（2026-08-22 运行时发现）。
 *
 * 背景：TopicEntity 新增 agentMeta（simple-json, nullable）时未同步迁移，
 * 导致 GET /api/topics（选题列表页）在生产模式必然 500：
 *   QueryFailedError: 字段 TopicEntity.agent_meta 不存在
 * 本迁移与既有 insight_meta/feedback_meta 同型（text 存 JSON）。
 */
export class AddTopicAgentMeta1787400000000 implements MigrationInterface {
  name = 'AddTopicAgentMeta1787400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasColumn = await queryRunner.hasColumn('topics', 'agent_meta');
    if (!hasColumn) {
      await queryRunner.query(
        `ALTER TABLE "topics" ADD COLUMN "agent_meta" text`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const hasColumn = await queryRunner.hasColumn('topics', 'agent_meta');
    if (hasColumn) {
      await queryRunner.query(`ALTER TABLE "topics" DROP COLUMN "agent_meta"`);
    }
  }
}
