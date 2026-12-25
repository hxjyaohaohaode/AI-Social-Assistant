import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * 智能素材关系表 — 素材间的语义化关系网络。
 *
 * 设计意图：
 * 1. relationType 六类关系覆盖常见素材关联场景：
 *    - same_person/same_scene：同一人物/场景（用于聚类辅助）
 *    - variant_of：变体关系（如不同滤镜版本）
 *    - prequel_of/sequel_of：上下集关系（视频系列）
 *    - style_of：风格相似关系
 * 2. confidence 用于 AI 推断关系的不确定性表达
 * 3. metadata 存储关系扩展信息（如相似度分数、关联时间戳等）
 * 4. 双向索引支持从任一端查询关系网络
 */
export type AssetRelationType =
  | 'same_person' | 'same_scene' | 'variant_of'
  | 'prequel_of' | 'sequel_of' | 'style_of';

@Entity('smart_asset_relation')
@Index(['fromAssetId'])
@Index(['toAssetId'])
@Index(['relationType'])
export class SmartAssetRelationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'from_asset_id', type: 'varchar' })
  fromAssetId: string;

  @Column({ name: 'to_asset_id', type: 'varchar' })
  toAssetId: string;

  @Column({ name: 'relation_type', type: 'varchar' })
  relationType: AssetRelationType;

  @Column({ type: 'real', nullable: true })
  confidence: number | null;

  @Column({ type: 'simple-json', default: '{}' })
  metadata: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
