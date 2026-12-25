import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Task 4.1: contents.topic_id + topics.hot_score/feedback_meta/last_feedback_at
 */
export class AddClosedLoopTopicContentLink1786900000000 implements MigrationInterface {
    name = 'AddClosedLoopTopicContentLink1786900000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "contents" ADD COLUMN "topic_id" character varying`);
        await queryRunner.query(`CREATE INDEX "IDX_content_topic" ON "contents" ("topic_id")`);
        await queryRunner.query(`ALTER TABLE "topics" ADD COLUMN "hot_score" float NOT NULL DEFAULT 0`);
        await queryRunner.query(`ALTER TABLE "topics" ADD COLUMN "feedback_meta" text`);
        await queryRunner.query(`ALTER TABLE "topics" ADD COLUMN "last_feedback_at" TIMESTAMP`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "topics" DROP COLUMN "last_feedback_at"`);
        await queryRunner.query(`ALTER TABLE "topics" DROP COLUMN "feedback_meta"`);
        await queryRunner.query(`ALTER TABLE "topics" DROP COLUMN "hot_score"`);
        await queryRunner.query(`DROP INDEX "IDX_content_topic"`);
        await queryRunner.query(`ALTER TABLE "contents" DROP COLUMN "topic_id"`);
    }

}
