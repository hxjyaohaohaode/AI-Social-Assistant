import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * 智能素材标签表 — 多维度标签体系。
 *
 * 设计意图：
 * 1. tagType 覆盖 11 个维度（人物/场景/动作/道具/情绪/品牌/时间/光线/构图/风格/自定义）
 * 2. confidence 记录 AI 识别置信度（0-1），manual 标签可为 null
 * 3. source 区分人工标注与 AI 自动识别，支持后续 AI 标签的审核与回填
 * 4. 复合索引 [assetId, tagType] 支持按素材+维度的高效查询
 */
export type AssetTagType =
  | 'person' | 'scene' | 'action' | 'prop' | 'emotion'
  | 'brand' | 'time' | 'light' | 'composition' | 'style' | 'custom';

@Entity('smart_asset_tag')
@Index(['assetId', 'tagType'])
@Index(['tagValue'])
export class SmartAssetTagEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'asset_id', type: 'varchar' })
  assetId: string;

  @Column({ name: 'tag_type', type: 'varchar' })
  tagType: AssetTagType;

  @Column({ name: 'tag_value', type: 'varchar' })
  tagValue: string;

  @Column({ type: 'real', nullable: true })
  confidence: number | null;

  @Column({ type: 'varchar' })
  source: 'manual' | 'ai';

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
