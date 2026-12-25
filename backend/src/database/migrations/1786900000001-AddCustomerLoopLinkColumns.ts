import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Wave 5 客户闭环打通（Task 4.2）：为闭环 4 张表补显式关联列（全部 nullable，无破坏性变更）
 *
 * 断链修复（每跳显式引用字段，禁止"同名巧合"式关联）：
 *   - leads.content_id        第 1 跳：采集互动的内容来源归因（原仅埋 metadata.sourceUrl JSON）
 *   - leads.score_detail      第 2/8 跳：评分因子快照（模型版本/维度分值/理由）+ 转化回流训练样本
 *   - cs_sessions2.lead_id    第 5 跳：客服会话 ↔ 线索（receiveMessage 反查线索池回填）
 *   - scrm_external_contacts.customer_id / lead_id
 *                             第 6 跳：SCRM 标签对象 ↔ 闭环客户/线索（手动导入路径，企微 contact_sync
 *                             显式未实现，经 capabilities 注册表登记，不在本迁移范围）
 *   - ct_conversion_events.content_id
 *                             第 7 跳：转化事件内容归因（未显式携带时从线索 contentId 透传）
 *
 * simple-json 列在 PostgreSQL 落为 text（与既有 sprite_workflows.nodes 同风格）。
 * down 为完整回滚：删索引 → 删列。
 *
 * 信息时效：截至 2026-08-14
 */
export class AddCustomerLoopLinkColumns1786900000001 implements MigrationInterface {
    name = 'AddCustomerLoopLinkColumns1786900000001'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // 第 1 跳：线索内容来源归因
        await queryRunner.query(`ALTER TABLE "leads" ADD COLUMN "content_id" character varying`);
        await queryRunner.query(`CREATE INDEX "IDX_lead_content_id" ON "leads" ("content_id") `);
        // 第 2/8 跳：评分因子快照 + 转化回流训练样本（simple-json → text）
        await queryRunner.query(`ALTER TABLE "leads" ADD COLUMN "score_detail" text`);

        // 第 5 跳：客服会话 ↔ 线索
        await queryRunner.query(`ALTER TABLE "cs_sessions2" ADD COLUMN "lead_id" character varying`);
        await queryRunner.query(`CREATE INDEX "IDX_cs_sessions2_lead_id" ON "cs_sessions2" ("lead_id") `);

        // 第 6 跳：SCRM 外部联系人 ↔ 闭环客户/线索
        await queryRunner.query(`ALTER TABLE "scrm_external_contacts" ADD COLUMN "customer_id" character varying`);
        await queryRunner.query(`CREATE INDEX "IDX_scrm_ext_contact_customer_id" ON "scrm_external_contacts" ("customer_id") `);
        await queryRunner.query(`ALTER TABLE "scrm_external_contacts" ADD COLUMN "lead_id" character varying`);
        await queryRunner.query(`CREATE INDEX "IDX_scrm_ext_contact_lead_id" ON "scrm_external_contacts" ("lead_id") `);

        // 第 7 跳：转化事件内容归因
        await queryRunner.query(`ALTER TABLE "ct_conversion_events" ADD COLUMN "content_id" character varying`);
        await queryRunner.query(`CREATE INDEX "IDX_ct_event_content_id" ON "ct_conversion_events" ("content_id") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "IDX_ct_event_content_id"`);
        await queryRunner.query(`ALTER TABLE "ct_conversion_events" DROP COLUMN "content_id"`);

        await queryRunner.query(`DROP INDEX "IDX_scrm_ext_contact_lead_id"`);
        await queryRunner.query(`ALTER TABLE "scrm_external_contacts" DROP COLUMN "lead_id"`);
        await queryRunner.query(`DROP INDEX "IDX_scrm_ext_contact_customer_id"`);
        await queryRunner.query(`ALTER TABLE "scrm_external_contacts" DROP COLUMN "customer_id"`);

        await queryRunner.query(`DROP INDEX "IDX_cs_sessions2_lead_id"`);
        await queryRunner.query(`ALTER TABLE "cs_sessions2" DROP COLUMN "lead_id"`);

        await queryRunner.query(`ALTER TABLE "leads" DROP COLUMN "score_detail"`);
        await queryRunner.query(`DROP INDEX "IDX_lead_content_id"`);
        await queryRunner.query(`ALTER TABLE "leads" DROP COLUMN "content_id"`);
    }

}