import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    Index,
    Unique,
} from 'typeorm';

/**
 * 内容多平台适配表 — 同一内容针对不同平台的定制化版本。
 *
 * 设计意图：
 * 1. platform 覆盖四大主流平台（douyin/xiaohongshu/wechat/bilibili）
 * 2. adapted* 字段存储针对该平台定制的标题/正文/标签/封面/时长
 * 3. adaptedTags 以 JSON 数组存储平台特定话题标签（如抖音 #话题 vs 小红书 [标签]）
 * 4. [contentId, platform] 唯一约束确保每内容每平台仅一个适配版本
 * 5. status 跟踪适配进度（draft→adapted→reviewed→published）
 *
 * 注意：与 publish/entities/publish-record.entity.ts 互补
 *   - publish_record 记录发布执行结果（账号/时间/外链）
 *   - content_platform_adaptation 记录发布前的内容适配工作
 */
export type AdaptedPlatform = 'douyin' | 'xiaohongshu' | 'wechat' | 'bilibili';

@Entity('content_platform_adaptation')
@Unique('uq_content_platform', ['contentId', 'platform'])
@Index(['contentId'])
@Index(['platform'])
@Index(['status'])
export class ContentPlatformAdaptationEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'content_id', type: 'varchar' })
    contentId: string;

    @Column({ type: 'varchar' })
    platform: AdaptedPlatform;

    @Column({ name: 'adapted_title', type: 'varchar', nullable: true })
    adaptedTitle: string;

    @Column({ name: 'adapted_body', type: 'text', nullable: true })
    adaptedBody: string;

    @Column({ name: 'adapted_tags', type: 'simple-json', default: '[]' })
    adaptedTags: string[];

    @Column({ name: 'adapted_cover', type: 'varchar', nullable: true })
    adaptedCover: string;

    @Column({ name: 'adapted_duration', type: 'int', nullable: true })
    adaptedDuration: number;

    @Column({ type: 'varchar', default: 'draft' })
    status: string;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
