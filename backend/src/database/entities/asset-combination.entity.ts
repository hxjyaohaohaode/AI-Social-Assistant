import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  Index,
} from 'typeorm';
import { UserEntity } from './user.entity';

/**
 * 素材组合预设实体（Task 15 SubTask 15.3）
 *
 * 设计意图：
 *   - 用户常用"人物 + 场景 + 道具"组合可保存为预设，避免每次重复选择
 *   - 在 AI 创作页（视频工作室等）可直接调用预设，加速创作流
 *   - 字段采用 simple-json 存储资产 ID 数组，避免多对多关联表的复杂度
 *
 * 字段说明：
 *   - characterAssetId: 人物素材 ID（必填，1 个）
 *   - sceneAssetId: 场景素材 ID（必填，1 个）
 *   - propAssetIds: 道具素材 ID 数组（可选，0-N 个）
 *   - backgroundAssetId: 背景素材 ID（可选）
 *   - musicAssetId: 音乐素材 ID（可选）
 */
@Entity('asset_combinations')
export class AssetCombinationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'name', type: 'varchar' })
  name: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'character_asset_id', type: 'varchar' })
  @Index('IDX_combination_character')
  characterAssetId: string;

  @Column({ name: 'scene_asset_id', type: 'varchar' })
  @Index('IDX_combination_scene')
  sceneAssetId: string;

  /** 道具资产 ID 数组（simple-json 序列化为字符串存储） */
  @Column({ name: 'prop_asset_ids', type: 'simple-json', nullable: true })
  propAssetIds: string[];

  @Column({ name: 'background_asset_id', type: 'varchar', nullable: true })
  backgroundAssetId: string | null;

  @Column({ name: 'music_asset_id', type: 'varchar', nullable: true })
  musicAssetId: string | null;

  /** 自定义标签（用于检索与分组） */
  @Column({ type: 'simple-array', nullable: true })
  tags: string[];

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @ManyToOne(() => UserEntity)
  creator: UserEntity;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
