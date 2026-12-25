﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, Index } from 'typeorm';
import { UserEntity } from './user.entity';

/**
 * 资产实体（Task 15 扩展）
 *
 * 新增字段（Task 15 SubTask 15.3 版本管理）：
 *   - version: 版本号，从 1 递增
 *   - parentAssetId: 父资产 ID（同源多版本关联），null 表示这是一条"主版本"
 *   - isCurrent: 是否为当前版本（同一 parentAssetId 下仅一条为 true）
 *
 * 设计意图：
 *   - 用户上传新版本时，旧版本保留为非 current，可回滚
 *   - 列表查询默认只展示 isCurrent=true 的资产，避免重复
 *   - parentAssetId 建立索引以加速"获取某资产的所有版本"查询
 */
/**
 * 性能优化（2026-07-20）：
 *   - 复合索引（fileType, createdAt）：覆盖按类型筛选并按时间排序的常见查询
 *   - category 索引：按分类筛选素材
 *   - uploadedBy 索引：按上传人查询
 *   - parentAssetId / isCurrent 索引：原有索引保留，用于版本链查询
 */
@Entity('assets')
@Index('IDX_asset_type_created', ['fileType', 'createdAt'])
@Index('IDX_asset_category', ['category'])
@Index('IDX_asset_uploader', ['uploadedBy'])
export class AssetEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'file_name' })
  fileName: string;

  @Column({ name: 'file_type' })
  fileType: string;

  @Column({ name: 'mime_type', type: 'varchar', nullable: true })
  mimeType: string;

  @Column({ name: 'file_size', type: 'integer', nullable: true })
  fileSize: number;

  @Column({ name: 'storage_path', type: 'varchar' })
  storagePath: string;

  @Column({ type: 'text', nullable: true })
  url: string;

  @Column({ name: 'thumbnail_url', type: 'text', nullable: true })
  thumbnailUrl: string;

  @Column({ type: 'simple-array', nullable: true })
  tags: string[];

  @Column({ nullable: true, type: 'varchar' })
  category: string;

  @Column({ nullable: true, type: 'int' })
  width: number;

  @Column({ nullable: true, type: 'int' })
  height: number;

  @Column({ nullable: true, type: 'int' })
  duration: number;

  @Column({ nullable: true, type: 'varchar' })
  source: string;

  @Column({ name: 'source_task_id', type: 'varchar', nullable: true })
  sourceTaskId: string;

  @Column({ name: 'uploaded_by', type: 'varchar', nullable: true })
  uploadedBy: string;

  /**
   * 版本号（Task 15 SubTask 15.3）
   * 主版本默认为 1，后续上传新版本时递增。
   */
  @Column({ name: 'version', type: 'int', default: 1 })
  version: number;

  /**
   * 父资产 ID（Task 15 SubTask 15.3）
   * - null: 该资产为"主版本"，列表中直接展示
   * - 非 null: 该资产是某主版本的历史版本，仅通过版本历史查询可见
   */
  @Column({ name: 'parent_asset_id', type: 'varchar', nullable: true })
  @Index('IDX_asset_parent')
  parentAssetId: string | null;

  /**
   * 是否为当前版本（Task 15 SubTask 15.3）
   * 同一 parentAssetId 链下仅一条为 true。回滚时切换此标记。
   */
  @Column({ name: 'is_current', type: 'boolean', default: true })
  @Index('IDX_asset_current')
  isCurrent: boolean;

  @ManyToOne(() => UserEntity)
  uploader: UserEntity;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}

