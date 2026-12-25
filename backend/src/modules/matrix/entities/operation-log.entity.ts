﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿﻿import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * 操作类型枚举：与前端 types/account.ts AccountOperationLog.operationType 完全一致。
 * - login: OAuth 授权登录/回调绑定
 * - publish: 内容发布
 * - sync: 账号数据同步
 * - oauth_refresh: OAuth 令牌刷新
 * - health_check: 健康检查
 */
export type OperationType = 'login' | 'publish' | 'sync' | 'oauth_refresh' | 'health_check';

/**
 * 操作状态枚举：与前端 types/account.ts AccountOperationLog.status 完全一致。
 */
export type OperationStatus = 'success' | 'failed';

/**
 * 矩阵账号操作日志实体。
 *
 * 修复说明：原 getOperationLogs 查询 accountRepo 冒充日志，字段契约完全不匹配
 * （前端期望 accountId/accountNickname/operationType/status/detail/operatorId/createdAt，
 * 后端返回 id/platform/platformUsername/accountStatus/updatedAt）。
 * 本实体提供真实的操作日志存储，字段与前端 AccountOperationLog 接口一一对应。
 */
@Entity('operation_logs')
export class OperationLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'account_id', type: 'varchar' })
  accountId: string;

  @Column({ name: 'account_nickname' })
  accountNickname: string;

  @Column()
  platform: string;

  @Column({ name: 'operation_type' })
  operationType: OperationType;

  @Column()
  status: OperationStatus;

  @Column({ type: 'text' })
  detail: string;

  @Column({ name: 'operator_id', type: 'varchar' })
  operatorId: string;

  @Index()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
