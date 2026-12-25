import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * 智能素材聚类表 — 素材的语义化分组。
 *
 * 设计意图：
 * 1. clusterType 三类：person_ip（人物 IP 矩阵）/ scene_group（场景分组）/ style_group（风格分组）
 * 2. coverAssetId 指向代表素材，用于聚类封面展示（仅存 ID 不建外键）
 * 3. assetCount 冗余计数，避免每次聚合查询 cluster_item 表
 * 4. 配合 cluster_item 关联表实现多对多关系
 */
export type ClusterType = 'person_ip' | 'scene_group' | 'style_group';

@Entity('smart_asset_cluster')
@Index(['clusterType'])
export class SmartAssetClusterEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'cluster_name', type: 'varchar' })
  clusterName: string;

  @Column({ name: 'cluster_type', type: 'varchar' })
  clusterType: ClusterType;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ name: 'cover_asset_id', type: 'varchar', nullable: true })
  coverAssetId: string;

  @Column({ name: 'asset_count', type: 'int', default: 0 })
  assetCount: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
