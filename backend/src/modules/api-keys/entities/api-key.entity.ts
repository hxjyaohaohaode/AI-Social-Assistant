import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import { UserEntity } from '../../../database/entities/user.entity';

@Entity('api_keys')
export class ApiKeyEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  provider: string;

  @Column({ name: 'key_name', type: 'varchar', nullable: true })
  keyName: string;

  /**
   * 加密后的 API Key 密文。
   *
   * 安全审计修复（2026-07-31）：添加 @Exclude() 装饰器，防止密文通过 HTTP 响应泄露。
   * 配合 ApiKeysController 上的 @UseInterceptors(ClassSerializerInterceptor) 使用，
   * ClassSerializerInterceptor 会在序列化时自动剔除被 @Exclude 标记的字段。
   *
   * 注意：本字段仅用于后端内部解密使用（getDecryptedKey/testConnection），
   * 永远不应通过 API 响应返回给前端。
   */
  @Exclude()
  @Column({ name: 'encrypted_key', type: 'text' })
  encryptedKey: string;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @Column({ name: 'daily_limit', type: 'int', nullable: true })
  dailyLimit: number;

  @Column({ name: 'used_today', default: 0, type: 'int' })
  usedToday: number;

  @Column({ name: 'last_reset_at', default: () => "now()", type: 'timestamp' })
  lastResetAt: Date;

  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  createdBy: string;

  @ManyToOne(() => UserEntity)
  creator: UserEntity;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
