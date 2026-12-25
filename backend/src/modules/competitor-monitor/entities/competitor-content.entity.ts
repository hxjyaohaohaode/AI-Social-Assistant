import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { CompetitorAccountEntity } from './competitor-account.entity';

/**
 * 竞品内容实体 — 抓取到的竞品视频/笔记快照。
 *
 * 设计意图：
 *   1. competitorAccountId + platformContentId 复合唯一索引，避免重复抓取入库
 *   2. publishTime 单独索引，便于按时间排序"最新发布"
 *   3. playCount/likeCount 等指标随抓取时间点不同而变化，
 *      每次抓取 UPSERT 覆盖最新值，crawledAt 记录最近抓取时间
 *   4. 不使用软删除：竞品主动移除时直接物理删除其内容，避免数据膨胀
 *
 * 信息时效：截至 2026-07-18
 */
@Entity('competitor_contents')
@Index(['competitorAccountId', 'platformContentId'], { unique: true })
@Index(['publishTime'])
@Index(['competitorAccountId'])
export class CompetitorContentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'competitor_account_id', type: 'varchar' })
  competitorAccountId: string;

  @ManyToOne(() => CompetitorAccountEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'competitor_account_id' })
  competitorAccount: CompetitorAccountEntity;

  /** 平台内容 ID（抖音 video_id / 小红书 note_id） */
  @Column({ name: 'platform_content_id', type: 'varchar' })
  platformContentId: string;

  @Column({ type: 'varchar', nullable: true })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ name: 'cover_url', type: 'text', nullable: true })
  coverUrl: string;

  @Column({ name: 'video_url', type: 'text', nullable: true })
  videoUrl: string;

  @Column({ name: 'publish_time', type: 'timestamp', nullable: true })
  publishTime: Date;

  @Column({ name: 'play_count', type: 'integer', default: 0 })
  playCount: number;

  @Column({ name: 'like_count', type: 'integer', default: 0 })
  likeCount: number;

  @Column({ name: 'comment_count', type: 'integer', default: 0 })
  commentCount: number;

  @Column({ name: 'share_count', type: 'integer', default: 0 })
  shareCount: number;

  @Column({ name: 'collect_count', type: 'integer', default: 0 })
  collectCount: number;

  /** 最近一次抓取时间（用于增量同步判断） */
  @Column({ name: 'crawled_at', type: 'timestamp' })
  crawledAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
