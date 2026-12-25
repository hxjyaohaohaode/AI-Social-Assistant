import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * Cookie 状态枚举（与 Python 子系统 COOKIE_STATUS_* 常量一致）。
 * - valid: Cookie 有效，可用于发布/爬取
 * - invalid: Cookie 已失效，需重新登录
 * - unknown: 状态未知，待检测
 * - expired: 即将过期（剩余 < 24h）
 */
export type CookieStatus = 'valid' | 'invalid' | 'unknown' | 'expired';

/**
 * Cookie 登录方式枚举。
 * - qr_code: 扫码登录（用户手机扫码确认）
 * - manual: 手动粘贴 Cookie
 * - import: 批量导入
 */
export type CookieLoginMethod = 'qr_code' | 'manual' | 'import';

/**
 * Cookie 自动化子系统 - Cookie 记录实体。
 *
 * 设计意图：
 *   - 与 matrix 模块的 platform_accounts 表通过 (platform, account_name) 业务键关联，
 *     不直接外键绑定 platform_accounts.id，以便 Cookie 子系统独立运维
 *   - cookie_json 以加密文本存储（AES-256-GCM），由 Python 子系统加解密
 *   - 状态字段 last_check_at 支持 5 分钟缓存（避免高频检测）
 *
 * 与 Python 子系统的表结构对齐：
 *   - 表名: cookies
 *   - 字段名: 与 Python 子系统 SQLAlchemy 模型完全一致（蛇形命名）
 *
 * 信息时效: 截至 2026-07-27
 */
@Entity('cookies')
@Index('IDX_cookies_platform_account', ['platform', 'accountName'])
@Index('IDX_cookies_status', ['status'])
@Index('IDX_cookies_last_check', ['lastCheckAt'])
export class CookieRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  @Column({ name: 'account_name', type: 'varchar' })
  accountName: string;

  /**
   * Cookie JSON 字符串（AES-256-GCM 加密后存储）。
   * Python 子系统持有加密密钥，NestJS 端不解析此字段。
   */
  @Column({ name: 'cookie_json', type: 'text' })
  cookieJson: string;

  @Column({
    type: 'varchar',
    default: 'unknown',
  })
  status: CookieStatus;

  /**
   * 关联的 platform_accounts.id（可空，允许 Cookie 子系统先于主项目账号存在）。
   */
  @Column({ name: 'platform_account_id', type: 'varchar', nullable: true })
  platformAccountId: string | null;

  @Column({ name: 'login_method', type: 'varchar', default: 'qr_code' })
  loginMethod: CookieLoginMethod;

  @Column({ name: 'qr_code_image_url', type: 'text', nullable: true })
  qrCodeImageUrl: string | null;

  @Column({ name: 'expires_at', type: 'timestamp', nullable: true })
  expiresAt: Date | null;

  @Column({ name: 'last_check_at', type: 'timestamp', nullable: true })
  lastCheckAt: Date | null;

  @Column({ name: 'last_check_error', type: 'text', nullable: true })
  lastCheckError: string | null;

  /**
   * 检查次数（累计），用于评估 Cookie 稳定性。
   */
  @Column({ name: 'check_count', type: 'int', default: 0 })
  checkCount: number;

  /**
   * 失败次数（连续），用于触发账号轮换。
   */
  @Column({ name: 'fail_count', type: 'int', default: 0 })
  failCount: number;

  @Column({ type: 'simple-json', default: '{}' })
  metadata: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
