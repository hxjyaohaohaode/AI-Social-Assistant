﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Unique,
} from 'typeorm';

@Entity('content_versions')
@Unique('UQ_content_version', ['contentId', 'versionNumber'])
export class ContentVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'content_id', type: 'varchar' })
  contentId: string;

  @Column({ name: 'version_number', type: 'int' })
  versionNumber: number;

  /**
   * 是否为草稿版本。
   * 设计意图：区分已发布快照与未发布草稿，支持版本回滚与历史对比。
   */
  @Column({ name: 'is_draft', type: 'boolean', default: false })
  isDraft: boolean;

  @Column({ nullable: true, type: 'varchar' })
  title: string;

  @Column({ type: 'text', nullable: true })
  body: string;

  @Column({ type: 'simple-array', nullable: true })
  hashtags: string[];

  @Column({ name: 'cover_text', type: 'varchar', nullable: true })
  coverText: string;

  @Column({ name: 'change_summary', type: 'text', nullable: true })
  changeSummary: string;

  /**
   * 版本元数据（扩展信息）。
   * 设计意图：存储与版本相关的非结构化信息，如生成该版本的 AI 模型、操作来源等。
   */
  @Column({ type: 'simple-json', default: '{}' })
  metadata: Record<string, unknown>;

  /**
   * 与上一版本的差异（JSON Patch 格式）。
   * 设计意图：避免每次版本对比都做全文 diff，提升历史对比性能。
   */
  @Column({ type: 'simple-json', nullable: true })
  diff: Record<string, unknown> | null;

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
