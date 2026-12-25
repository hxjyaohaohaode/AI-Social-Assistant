import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
} from 'typeorm';

/**
 * 竞品账号实体 — 监控的外部平台账号（非自身矩阵账号）。
 *
 * 设计意图：
 *   1. 与 platform_accounts（自身矩阵账号）严格隔离，避免数据污染
 *   2. platform + accountId 复合唯一索引，防止同一竞品重复添加
 *   3. 软删除（DeleteDateColumn）支持"移除后恢复"，便于误操作回滚
 *   4. followerCount/noteCount/likeCount 冗余存储最近一次抓取的快照，
 *      避免列表展示时还需 JOIN competitor_contents 聚合计算
 *
 * 信息时效：截至 2026-07-18
 */
export type CompetitorPlatform = 'douyin' | 'xiaohongshu';

export type CompetitorStatus = 'active' | 'paused' | 'invalid';

@Entity('competitor_accounts')
@Index(['platform', 'accountId'], { unique: true })
export class CompetitorAccountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  platform: CompetitorPlatform;

  /** 平台原始账号 ID（抖音 openId / 小红书 userId） */
  @Column({ name: 'account_id', type: 'varchar' })
  accountId: string;

  @Column({ type: 'varchar', nullable: true })
  nickname: string;

  @Column({ type: 'text', nullable: true })
  avatar: string;

  @Column({ name: 'follower_count', type: 'integer', default: 0 })
  followerCount: number;

  /** 笔记/视频总数 */
  @Column({ name: 'note_count', type: 'integer', default: 0 })
  noteCount: number;

  @Column({ name: 'like_count', type: 'integer', default: 0 })
  likeCount: number;

  @Column({ type: 'varchar', default: 'active' })
  status: CompetitorStatus;

  /** 添加人用户 ID（关联 users 表） */
  @Column({ name: 'added_by', type: 'varchar' })
  addedBy: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /** 软删除：null=未删除；非 null=已移入回收站（可恢复） */
  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}
