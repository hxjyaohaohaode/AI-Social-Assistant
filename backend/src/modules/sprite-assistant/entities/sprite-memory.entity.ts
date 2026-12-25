﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * 智能助手长期记忆实体
 *
 * 设计意图（mem0 设计理念）：
 * - 跨会话存储用户偏好 / 历史决策 / 交互摘要
 * - embedding 字段持久化 TF-IDF 向量（JSON 数组），用于余弦相似度检索
 * - 不依赖外部向量数据库，全部走 PostgreSQL，简化部署
 */
@Entity('sprite_memories')
@Index(['userId', 'createdAt'])
export class SpriteMemoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'varchar' })
  @Index()
  userId: string;

  @Column({ type: 'text' })
  content: string;

  @Column({ name: 'memory_type', default: 'general' })
  memoryType: 'preference' | 'decision' | 'summary' | 'fact' | 'general';

  @Column({ type: 'simple-json', nullable: true })
  metadata: Record<string, unknown>;

  /** TF-IDF 向量（token -> 权重的稀疏表示），用于余弦相似度检索 */
  @Column({ type: 'simple-json', nullable: true })
  embedding: Record<string, number>;

  @Column({ name: 'importance', type: 'float', default: 0.5 })
  importance: number;

  @Column({ name: 'last_accessed_at', nullable: true, type: 'timestamp' })
  lastAccessedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
