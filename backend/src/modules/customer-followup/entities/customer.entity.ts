import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * 客户实体
 *
 * 设计意图：
 *   承载客户跟进模块中的客户主数据，独立于 lead-engine 的 LeadEntity。
 *   LeadEntity 表征"线索"（未确认的潜在客户），CustomerEntity 表征"客户"
 *   （已建立联系、需持续跟进的实体）。两者通过 leadId 软关联。
 *
 * 信息时效：截至 2026-07-15
 */
@Entity('cf_customers')
export class CustomerEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** 关联线索 ID（可空，独立客户无对应线索） */
  @Index()
  @Column({ name: 'lead_id', type: 'varchar', nullable: true })
  leadId: string | null;

  /** 客户名称（昵称或备注名） */
  @Column({ type: 'varchar', length: 128 })
  name: string;

  /** 联系方式（电话/邮箱/微信号等，JSON 字符串） */
  @Column({ name: 'contact_info', type: 'text', nullable: true })
  contactInfo: string | null;

  /** 来源平台：douyin / xiaohongshu / wechat_channel / offline 等 */
  @Index()
  @Column({ type: 'varchar', length: 32 })
  platform: string;

  /** 客户来源细分（如：评论区 / 私信 / 直播间 / 主动添加） */
  @Column({ type: 'varchar', length: 64, nullable: true })
  source: string | null;

  /** 标签（simple-json 数组：['高意向', 'VIP']） */
  @Column({ type: 'simple-json', default: '[]' })
  tags: string[];

  /** 客户阶段：lead / contacted / interested / converted / churned */
  @Index()
  @Column({ default: 'lead', type: 'varchar', length: 32 })
  stage: 'lead' | 'contacted' | 'interested' | 'converted' | 'churned';

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
