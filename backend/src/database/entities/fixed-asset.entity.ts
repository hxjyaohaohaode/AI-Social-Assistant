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
 * 固定素材实体（Task 33 SubTask 33.6）
 *
 * 与 AssetEntity（动态素材）的区别：
 *   - AssetEntity：用户上传或 AI 生成的素材，按需创建，支持版本管理
 *   - FixedAssetEntity：预置的固定人物/场景/道具素材，按适应情况分类，
 *     支持上传/替换/版本管理，用于 AI 创作时的固定素材选择
 *
 * 分类（adaptation）字段说明：
 *   - character：人物素材，按"形象风格"细分（如"商务精英""清新少女"）
 *   - scene：场景素材，按"环境类型"细分（如"办公室""户外"）
 *   - prop：道具素材，按"用途"细分
 *   - background：背景素材
 *   - music：音乐素材
 *
 * 版本管理：同 assetId 下多版本，isCurrent 标记当前版本。
 */
@Entity('fixed_assets')
export class FixedAssetEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 素材名称 */
  @Column({ name: 'name', type: 'varchar' })
  name: string;

  /** 大类：character / scene / prop / background / music */
  @Column({ name: 'category', type: 'varchar' })
  @Index('IDX_fixed_asset_category')
  category: string;

  /**
   * 适应情况子分类
   * - character: 形象风格（如"商务精英""清新少女""二次元"）
   * - scene: 环境类型（如"办公室""户外""室内"）
   * - prop: 用途（如"食品""电子产品"）
   */
  @Column({ name: 'adaptation', type: 'varchar', nullable: true })
  @Index('IDX_fixed_asset_adaptation')
  adaptation: string | null;

  /** 文件类型：image / video / audio / document */
  @Column({ name: 'file_type', type: 'varchar' })
  fileType: string;

  @Column({ name: 'mime_type', type: 'varchar', nullable: true })
  mimeType: string;

  @Column({ name: 'file_size', type: 'integer', nullable: true })
  fileSize: number;

  /** MinIO 存储路径 */
  @Column({ name: 'storage_path', type: 'varchar' })
  storagePath: string;

  /** 访问 URL */
  @Column({ type: 'text', nullable: true })
  url: string;

  @Column({ name: 'thumbnail_url', type: 'text', nullable: true })
  thumbnailUrl: string | null;

  /** 标签列表 */
  @Column({ type: 'simple-array', nullable: true })
  tags: string[];

  /** 图片宽度 */
  @Column({ nullable: true, type: 'int' })
  width: number | null;

  /** 图片高度 */
  @Column({ nullable: true, type: 'int' })
  height: number | null;

  /** 视频时长（秒） */
  @Column({ nullable: true, type: 'int' })
  duration: number | null;

  /** 描述说明 */
  @Column({ type: 'text', nullable: true })
  description: string | null;

  /**
   * 版本号
   * 主版本默认为 1，替换时递增
   */
  @Column({ name: 'version', type: 'int', default: 1 })
  version: number;

  /**
   * 父素材 ID
   * - null: 主版本
   * - 非 null: 历史版本
   */
  @Column({ name: 'parent_id', type: 'varchar', nullable: true })
  @Index('IDX_fixed_asset_parent')
  parentId: string | null;

  /** 是否为当前版本 */
  @Column({ name: 'is_current', type: 'boolean', default: true })
  @Index('IDX_fixed_asset_current')
  isCurrent: boolean;

  /** 是否启用 */
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  /** 排序权重 */
  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @ManyToOne(() => UserEntity)
  uploader: UserEntity;

  @Column({ name: 'uploaded_by', type: 'varchar', nullable: true })
  uploadedBy: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
