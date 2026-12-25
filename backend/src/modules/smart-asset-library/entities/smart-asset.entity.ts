import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * 智能素材主表 — 素材库的核心实体。
 *
 * 设计意图：
 * 1. 统一管理 image/video 两类素材，承载文件存储位置与 OSS Key
 * 2. fileHash 用于去重与秒传判断，metadata 存储宽泛的扩展信息（分辨率/时长/拍摄参数等）
 * 3. source 区分上传/AI 生成/导入三种来源，便于溯源与统计
 * 4. 不与 user 表建立外键，仅以 userId 索引关联，保持跨模块解耦
 */
@Entity('smart_asset')
@Index(['userId', 'type'])
@Index(['fileHash'])
export class SmartAssetEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'varchar' })
  userId: string;

  @Column({ type: 'varchar' })
  type: 'image' | 'video';

  @Column({ name: 'file_path', type: 'varchar' })
  filePath: string;

  @Column({ name: 'thumbnail_path', type: 'varchar', nullable: true })
  thumbnailPath: string | null;

  @Column({ name: 'oss_key', type: 'varchar', nullable: true })
  ossKey: string | null;

  @Column({ name: 'file_hash', type: 'varchar', nullable: true })
  fileHash: string | null;

  @Column({ type: 'simple-json', default: '{}' })
  metadata: Record<string, unknown>;

  @Column({ default: 'active', type: 'varchar' })
  status: string;

  @Column({ type: 'varchar' })
  source: 'upload' | 'ai_generated' | 'imported';

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ name: 'deleted_at', type: 'timestamp', nullable: true })
  @Index()
  deletedAt: Date | null;
}
