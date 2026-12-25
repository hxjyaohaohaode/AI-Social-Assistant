import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  Unique,
} from 'typeorm';

/**
 * 聚类-素材关联表 — cluster 与 asset 的多对多关系。
 *
 * 设计意图：
 * 1. role 区分主素材(primary)/变体(variant)/关联(related)，支持聚类内的层级表达
 * 2. [clusterId, assetId] 唯一约束防止同一素材重复加入同一聚类
 * 3. 双索引支持按聚类查素材与按素材查聚类的双向查询
 * 4. 不建外键，删除聚类/素材时由应用层负责清理关联
 */
@Entity('smart_asset_cluster_item')
@Unique('uq_cluster_asset', ['clusterId', 'assetId'])
@Index(['clusterId'])
@Index(['assetId'])
export class SmartAssetClusterItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'cluster_id', type: 'varchar' })
  clusterId: string;

  @Column({ name: 'asset_id', type: 'varchar' })
  assetId: string;

  @Column({ type: 'varchar', default: 'related' })
  role: 'primary' | 'variant' | 'related';

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
