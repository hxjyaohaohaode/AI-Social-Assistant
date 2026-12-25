﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * 账号绑定方式枚举（Task 18.1）。
 * - cookie: 通过复制浏览器 Cookie 绑定（小红书/视频号）
 * - oauth: 通过平台 OAuth 授权绑定（抖音）
 * - manual: 仅记录账号信息未绑定凭证
 */
export type AccountBindingType = 'cookie' | 'oauth' | 'manual';

/**
 * 性能优化（2026-07-20）：
 *   - 复合索引（platform, accountStatus）：覆盖"按平台+状态"筛选矩阵账号的常见查询
 *   - createdBy 索引：按创建人查询其管理的账号
 *   - groupId 索引：按分组筛选账号
 *   - 复合索引（platform, platformUserId）：用于 OAuth 回调按平台+openId 查询账号
 */
@Entity('platform_accounts')
@Index('IDX_pa_platform_status', ['platform', 'accountStatus'])
@Index('IDX_pa_creator', ['createdBy'])
@Index('IDX_pa_group', ['groupId'])
@Index('IDX_pa_platform_uid', ['platform', 'platformUserId'])
export class PlatformAccountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  /**
   * Task 18.1: 账号绑定方式。
   * 默认根据凭证自动推断：有 accessToken 视为 oauth，有 cookieData 视为 cookie，否则为 manual。
   * 旧数据迁移：通过 synchronize 自动添加列，默认值 'manual'，由后续健康检查/绑定操作回填。
   */
  @Column({ name: 'binding_type', type: 'varchar', default: 'manual' })
  bindingType: AccountBindingType;

  @Column({ name: 'platform_user_id', type: 'varchar', nullable: true })
  platformUserId: string;

  @Column({ name: 'platform_username', type: 'varchar', nullable: true })
  platformUsername: string;

  @Column({ name: 'display_name', type: 'varchar', nullable: true })
  displayName: string;

  @Column({ name: 'avatar_url', type: 'text', nullable: true })
  avatarUrl: string;

  @Column({ name: 'access_token', type: 'text', nullable: true })
  accessToken: string | null;

  @Column({ name: 'refresh_token', type: 'text', nullable: true })
  refreshToken: string | null;

  @Column({ name: 'token_expires_at', type: 'timestamp', nullable: true })
  tokenExpiresAt: Date | null;

  @Column({ name: 'cookie_data', type: 'text', nullable: true })
  cookieData: string | null;

  @Column({ name: 'account_status', default: 'active', type: 'varchar' })
  accountStatus: 'active' | 'expired' | 'disabled' | 'banned' | 'warning';

  @Column({ name: 'health_score', default: 100 })
  healthScore: number;

  @Column({ name: 'follower_count', type: 'varchar', nullable: true })
  followerCount: number;

  @Column({ name: 'proxy_config', type: 'simple-json', nullable: true })
  proxyConfig: Record<string, unknown>;

  @Column({ type: 'simple-json', default: '{}' })
  metadata: Record<string, unknown>;

  @Column({ name: 'group_id', type: 'varchar', nullable: true })
  groupId: string;

  @Column({ name: 'last_sync_at', nullable: true, type: 'timestamp' })
  lastSyncAt: Date;

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
