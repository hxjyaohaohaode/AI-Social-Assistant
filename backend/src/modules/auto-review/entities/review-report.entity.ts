import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
} from 'typeorm';

/**
 * 自动审片报告实体（Task 26）
 *
 * 设计意图：
 * - 记录每次审片的完整结果（五维度评分 + 建议 + 总分）
 * - assetId 关联素材库；contentType 区分视频 / 图片
 * - dimensions / suggestions 使用 simple-json 存储结构化数据
 * - 平台规范数据（抖音/小红书/视频号/B站）由 service 内常量维护
 *
 * 信息时效：截至 2026-07-16，平台规范依据各平台公开文档整理
 */
@Entity('auto_review_reports')
@Index(['assetId'])
@Index(['createdAt'])
export class ReviewReportEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'asset_id', type: 'varchar' })
    assetId: string;

    @Column({ name: 'content_type', type: 'varchar' })
    contentType: 'video' | 'image';

    @Column({ name: 'overall_score', type: 'integer' })
    overallScore: number;

    @Column({ name: 'platform', type: 'varchar' })
    platform: string;

    @Column({ type: 'simple-json' })
    dimensions: Array<{
        name: string;
        score: number;
        issues: string[];
        suggestions: string[];
    }>;

    @Column({ type: 'simple-json', nullable: true })
    suggestions: string[];

    @Column({ type: 'text', nullable: true })
    summary: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
