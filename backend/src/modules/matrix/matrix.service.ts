import { Injectable } from '@nestjs/common';
import { PlatformAccountEntity } from './entities/platform-account.entity';
import { AccountGroupEntity } from './entities/account-group.entity';
import { OperationLogEntity } from './entities/operation-log.entity';
import { MatrixAccountService } from './services/matrix-account.service';
import type { SanitizedPlatformAccount } from './services/matrix-account.service';
import { MatrixGroupService } from './services/matrix-group.service';
import type { GroupWithAccountCount } from './services/matrix-group.service';
import { MatrixHealthService } from './services/matrix-health.service';
import { MatrixOAuthService } from './services/matrix-oauth.service';
import { MatrixOperationLogService } from './services/matrix-operation-log.service';

// 重新导出类型，保持外部 import 路径不变（其他模块可从 matrix.service.ts 导入这些类型）
export type { SanitizedPlatformAccount } from './services/matrix-account.service';
export type { GroupWithAccountCount } from './services/matrix-group.service';

/**
 * 矩阵号管理主服务（协调器）
 *
 * 职责：作为 MatrixModule 对外的统一入口，对外保持原有 public API 不变，
 *      内部将不同业务子域委托给对应的子 Service。
 *
 * 拆分背景：原 matrix.service.ts 单文件达 691 行，超过项目规范 300 行上限。
 * 拆分方案：
 *   - MatrixAccountService        → 账号 CRUD、凭证绑定/解绑、脱敏、Token 解密
 *   - MatrixGroupService          → 分组 CRUD、批量分配
 *   - MatrixHealthService         → 真实健康检查（调用平台 API）
 *   - MatrixOAuthService          → OAuth 授权、令牌刷新、账号同步
 *   - MatrixOperationLogService   → 操作日志的写入与查询
 *
 * Controller 无需修改：所有 public 方法签名保持不变，仅内部实现改为委托调用。
 *
 * 类型导出：SanitizedPlatformAccount 与 GroupWithAccountCount 已迁移至对应子 Service 文件，
 *          此处通过 re-export 别名保持向后兼容（其他模块若从本文件导入类型仍可用）。
 */
@Injectable()
export class MatrixService {
  constructor(
    private readonly accountService: MatrixAccountService,
    private readonly groupService: MatrixGroupService,
    private readonly healthService: MatrixHealthService,
    private readonly oauthService: MatrixOAuthService,
    private readonly operationLogService: MatrixOperationLogService,
  ) { }

  // -------------------- 账号管理（委托给 MatrixAccountService） --------------------

  async createAccount(
    data: Partial<PlatformAccountEntity>,
    userId: string,
  ): Promise<PlatformAccountEntity> {
    return this.accountService.createAccount(data, userId);
  }

  async findAllAccounts(
    page = 1,
    limit = 20,
    platform?: string,
    filters?: { status?: string; groupId?: string; keyword?: string },
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<{ items: PlatformAccountEntity[]; total: number }> {
    return this.accountService.findAllAccounts(page, limit, platform, filters, actor);
  }

  async findAccountById(id: string, actor?: { id: string; roleCodes?: string[] }): Promise<PlatformAccountEntity> {
    return this.accountService.findAccountById(id, actor);
  }

  async getAbnormalAccountCount(userId: string): Promise<number> {
    return this.accountService.getAbnormalAccountCount(userId);
  }

  sanitizeAccount(account: PlatformAccountEntity): SanitizedPlatformAccount {
    return this.accountService.sanitizeAccount(account);
  }

  async updateAccount(
    id: string,
    data: Partial<PlatformAccountEntity>,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<PlatformAccountEntity> {
    return this.accountService.updateAccount(id, data, actor);
  }

  bindCookie(accountId: string, cookieData: string, actor?: { id: string; roleCodes?: string[] }): Promise<void> {
    return this.accountService.bindCookie(accountId, cookieData, actor);
  }

  bindOAuth(
    accountId: string,
    code: string,
    actor?: { id: string; roleCodes?: string[] },
  ): Promise<{ accountId: string; platform: string; message: string }> {
    return this.accountService.bindOAuth(accountId, code, actor);
  }

  unbindAccount(accountId: string, actor?: { id: string; roleCodes?: string[] }): Promise<void> {
    return this.accountService.unbindAccount(accountId, actor);
  }

  async removeAccount(id: string, actor?: { id: string; roleCodes?: string[] }): Promise<void> {
    return this.accountService.removeAccount(id, actor);
  }

  decryptToken(encrypted: string): string {
    return this.accountService.decryptToken(encrypted);
  }

  // -------------------- 分组管理（委托给 MatrixGroupService） --------------------

  async createGroup(
    data: Partial<AccountGroupEntity>,
    userId: string,
  ): Promise<AccountGroupEntity> {
    return this.groupService.createGroup(data, userId);
  }

  async findAllGroups(
    page = 1,
    limit = 50,
  ): Promise<{ items: GroupWithAccountCount[]; total: number }> {
    return this.groupService.findAllGroups(page, limit);
  }

  async findGroupById(id: string): Promise<AccountGroupEntity> {
    return this.groupService.findGroupById(id);
  }

  async updateGroup(id: string, data: { name?: string; description?: string }): Promise<AccountGroupEntity> {
    return this.groupService.updateGroup(id, data);
  }

  async removeGroup(id: string): Promise<void> {
    return this.groupService.removeGroup(id);
  }

  async assignAccountsToGroup(
    groupId: string,
    accountIds: string[],
  ): Promise<{ assigned: number; groupId: string }> {
    return this.groupService.assignAccountsToGroup(groupId, accountIds);
  }

  // -------------------- 健康检查（委托给 MatrixHealthService） --------------------

  async performHealthCheck(id: string): Promise<Record<string, unknown>> {
    return this.healthService.performHealthCheck(id);
  }

  // -------------------- OAuth 授权与同步（委托给 MatrixOAuthService） --------------------

  async authorizeOAuth(platform: string, userId: string): Promise<Record<string, unknown>> {
    return this.oauthService.authorizeOAuth(platform, userId);
  }

  async refreshOAuthToken(id: string): Promise<Record<string, unknown>> {
    return this.oauthService.refreshOAuthToken(id);
  }

  async syncAccount(accountId: string, operatorId?: string): Promise<Record<string, unknown>> {
    return this.oauthService.syncAccount(accountId, operatorId);
  }

  // -------------------- 操作日志（委托给 MatrixOperationLogService） --------------------

  async getOperationLogs(
    page = 1,
    limit = 20,
    accountId?: string,
  ): Promise<{ items: OperationLogEntity[]; total: number }> {
    return this.operationLogService.getOperationLogs(page, limit, accountId);
  }
}
