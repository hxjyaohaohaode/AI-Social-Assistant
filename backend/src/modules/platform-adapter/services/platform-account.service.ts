import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, Not } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PlatformAccountEntity } from '../../matrix/entities/platform-account.entity';
import { SecurityService } from '../../matrix/services/security.service';
import { PlatformAdapterFactory } from './platform-adapter.factory';
import { AuditLogEntity } from '../../../common/entities/audit-log.entity';

/** 账号健康度检测结果 */
export interface AccountHealthResult {
    accountId: string;
    platform: string;
    status: 'active' | 'expired' | 'disabled' | 'banned' | 'warning';
    healthScore: number;
    isTokenExpired: boolean;
    tokenExpiresAt: Date | null;
    message: string;
    checkedAt: string;
}

/** 脱敏账号（不暴露加密 token） */
export type SanitizedAccount = Omit<
    PlatformAccountEntity,
    'accessToken' | 'refreshToken' | 'cookieData'
> & {
    hasAccessToken: boolean;
    hasRefreshToken: boolean;
    hasCookieData: boolean;
};

/**
 * 平台账号管理 Service
 * - 添加平台账号（OAuth 授权后存库）
 * - 查询账号列表（含 token 状态）
 * - 定时刷新 token（每小时扫描 1 小时内即将过期的 token）
 * - 删除账号（软删除：accountStatus → disabled，保留审计）
 * - 账号健康度检测（综合 token 有效性 + 过期时间 + 同步时间）
 */
@Injectable()
export class PlatformAccountService {
    private readonly logger = new Logger(PlatformAccountService.name);

    constructor(
        @InjectRepository(PlatformAccountEntity)
        private readonly accountRepo: Repository<PlatformAccountEntity>,
        @InjectRepository(AuditLogEntity)
        private readonly auditRepo: Repository<AuditLogEntity>,
        private readonly securityService: SecurityService,
        private readonly adapterFactory: PlatformAdapterFactory,
    ) { }

    // ============ 账号 CRUD ============

    /**
     * 通过 OAuth 回调结果新增/更新平台账号
     * 设计意图：同一 openId 复用已有记录，避免重复账号
     */
    async upsertFromOAuth(
        platform: 'douyin' | 'xiaohongshu' | 'wechat_channel',
        userId: string,
        tokenData: {
            accessToken: string;
            refreshToken: string;
            expiresIn: number;
            openId: string;
            userInfo?: { nickname?: string; avatar?: string };
        },
    ): Promise<PlatformAccountEntity> {
        let account = await this.accountRepo.findOne({
            where: { platform, platformUserId: tokenData.openId },
        });

        const encryptedAccess = this.securityService.encrypt(tokenData.accessToken);
        const encryptedRefresh = this.securityService.encrypt(tokenData.refreshToken);
        const expiresAt = new Date(Date.now() + tokenData.expiresIn * 1000);

        if (account) {
            account.accessToken = encryptedAccess;
            account.refreshToken = encryptedRefresh;
            account.tokenExpiresAt = expiresAt;
            account.bindingType = 'oauth';
            account.accountStatus = 'active';
            account.healthScore = 100;
            account.lastSyncAt = new Date();
            if (tokenData.userInfo?.nickname && !account.displayName) {
                account.displayName = tokenData.userInfo.nickname;
            }
            if (tokenData.userInfo?.avatar && !account.avatarUrl) {
                account.avatarUrl = tokenData.userInfo.avatar;
            }
        } else {
            account = this.accountRepo.create({
                platform,
                platformUserId: tokenData.openId,
                displayName: tokenData.userInfo?.nickname || tokenData.openId,
                avatarUrl: tokenData.userInfo?.avatar,
                accessToken: encryptedAccess,
                refreshToken: encryptedRefresh,
                tokenExpiresAt: expiresAt,
                bindingType: 'oauth',
                accountStatus: 'active',
                healthScore: 100,
                createdBy: userId,
                lastSyncAt: new Date(),
            });
        }

        const saved = await this.accountRepo.save(account);
        await this.writeAuditLog(userId, 'create', 'platform_account', saved.id, {
            platform,
            openId: tokenData.openId,
        });
        this.logger.log(`OAuth 账号已保存: platform=${platform}, accountId=${saved.id}`);
        return saved;
    }

    /** 查询账号列表（脱敏返回） */
    async listAccounts(filters?: {
        platform?: string;
        status?: string;
        keyword?: string;
    }): Promise<{ items: SanitizedAccount[]; total: number }> {
        const qb = this.accountRepo.createQueryBuilder('a');
        if (filters?.platform) {
            qb.andWhere('a.platform = :platform', { platform: filters.platform });
        }
        if (filters?.status) {
            qb.andWhere('a.accountStatus = :status', { status: filters.status });
        }
        if (filters?.keyword) {
            qb.andWhere('(a.platformUsername LIKE :kw OR a.displayName LIKE :kw)', {
                kw: `%${filters.keyword}%`,
            });
        }
        // 2026-08-23 P2：移除 .limit(100)——raw limit 会同时进入 COUNT 查询，
        // 导致 total 被 100 截断；列表量级可控，全量返回保证 total 准确
        qb.orderBy('a.createdAt', 'DESC');
        const [items, total] = await qb.getManyAndCount();
        return { items: items.map((a) => this.sanitize(a)), total };
    }

    /** 查询单个账号（含解密后的 token，仅内部使用） */
    async getAccountWithCredentials(id: string): Promise<PlatformAccountEntity> {
        const account = await this.accountRepo.findOne({ where: { id } });
        if (!account) {
            throw new NotFoundException(`平台账号 ${id} 不存在`);
        }
        return account;
    }

    /** 软删除账号：保留审计数据，仅置为 disabled 状态 */
    async softDeleteAccount(id: string, operatorId: string): Promise<void> {
        const account = await this.getAccountWithCredentials(id);
        account.accountStatus = 'disabled';
        account.accessToken = null;
        account.refreshToken = null;
        account.cookieData = null;
        account.tokenExpiresAt = null;
        account.healthScore = 0;
        await this.accountRepo.save(account);
        await this.writeAuditLog(operatorId, 'delete', 'platform_account', id, {
            platform: account.platform,
            openId: account.platformUserId,
        });
        this.logger.log(`账号已软删除: id=${id}, platform=${account.platform}`);
    }

    // ============ Token 刷新 ============

    /** 手动刷新单个账号 token */
    async refreshToken(accountId: string, operatorId?: string): Promise<{ success: boolean; message: string }> {
        const account = await this.getAccountWithCredentials(accountId);
        if (!account.refreshToken) {
            throw new BadRequestException(`账号 ${accountId} 没有 refreshToken，无法刷新`);
        }
        if (!account.platform || account.platform === 'wechat_channel') {
            throw new BadRequestException(`平台 ${account.platform} 暂不支持 token 刷新`);
        }

        try {
            const adapter = this.adapterFactory.get(account.platform);
            const decryptedRefresh = this.securityService.decrypt(account.refreshToken);
            const refreshed = await adapter.refreshAccessToken(decryptedRefresh);

            account.accessToken = this.securityService.encrypt(refreshed.accessToken);
            account.refreshToken = this.securityService.encrypt(refreshed.refreshToken);
            account.tokenExpiresAt = new Date(Date.now() + refreshed.expiresIn * 1000);
            account.accountStatus = 'active';
            account.lastSyncAt = new Date();
            await this.accountRepo.save(account);

            await this.writeAuditLog(operatorId || account.createdBy || 'system', 'update', 'platform_account', accountId, {
                action: 'token_refresh',
                success: true,
            });
            this.logger.log(`Token 刷新成功: accountId=${accountId}`);
            return { success: true, message: 'Token 刷新成功' };
        } catch (err) {
            account.accountStatus = 'expired';
            account.healthScore = Math.max(0, account.healthScore - 30);
            await this.accountRepo.save(account);
            await this.writeAuditLog(operatorId || account.createdBy || 'system', 'update', 'platform_account', accountId, {
                action: 'token_refresh',
                success: false,
                error: (err as Error).message,
            });
            this.logger.error(`Token 刷新失败: accountId=${accountId}, error=${(err as Error).message}`);
            return { success: false, message: `Token 刷新失败: ${(err as Error).message}` };
        }
    }

    /**
     * 定时任务：每小时扫描 1 小时内即将过期的 token 并自动刷新
     * 设计意图：避免用户发布时才发现 token 过期
     */
    @Cron(CronExpression.EVERY_HOUR)
    async autoRefreshExpiringTokens(): Promise<void> {
        const threshold = new Date(Date.now() + 60 * 60 * 1000); // 1 小时后过期
        try {
            const accounts = await this.accountRepo.find({
                where: {
                    accountStatus: Not('disabled'),
                    tokenExpiresAt: LessThan(threshold),
                },
            });
            if (accounts.length === 0) return;
            this.logger.log(`定时刷新：发现 ${accounts.length} 个即将过期的 token`);

            for (const account of accounts) {
                if (!account.refreshToken || !account.platform || account.platform === 'wechat_channel') continue;
                try {
                    await this.refreshToken(account.id, 'system');
                } catch (err) {
                    this.logger.warn(`自动刷新 token 失败: accountId=${account.id}, error=${(err as Error).message}`);
                }
            }
        } catch (err) {
            this.logger.error(`定时刷新 token 任务异常: ${(err as Error).message}`);
        }
    }

    // ============ 健康度检测 ============

    /**
     * 账号健康度检测
     * 评分规则：
     *  - token 未过期：40 分
     *  - 距离过期 > 24h：额外 20 分
     *  - 最近 7 天有同步记录：20 分
     *  - 账号状态 active/warning：20 分
     */
    async checkHealth(accountId: string): Promise<AccountHealthResult> {
        const account = await this.getAccountWithCredentials(accountId);
        let score = 0;
        let isTokenExpired = false;
        const messages: string[] = [];

        if (account.tokenExpiresAt) {
            const now = Date.now();
            const expiresAt = account.tokenExpiresAt.getTime();
            if (expiresAt > now) {
                score += 40;
                messages.push('Token 有效');
                if (expiresAt - now > 24 * 3600 * 1000) {
                    score += 20;
                    messages.push('Token 距离过期 > 24h');
                } else {
                    score += 10;
                    messages.push('Token 即将过期');
                }
            } else {
                isTokenExpired = true;
                messages.push('Token 已过期');
                if (account.accountStatus !== 'disabled') {
                    account.accountStatus = 'expired';
                }
            }
        } else if (account.cookieData) {
            score += 40;
            messages.push('Cookie 凭证存在');
        } else {
            messages.push('账号无凭证');
        }

        if (account.lastSyncAt && Date.now() - account.lastSyncAt.getTime() < 7 * 24 * 3600 * 1000) {
            score += 20;
            messages.push('最近 7 天有同步');
        }
        if (account.accountStatus === 'active' || account.accountStatus === 'warning') {
            score += 20;
        }

        account.healthScore = score;
        await this.accountRepo.save(account);

        return {
            accountId: account.id,
            platform: account.platform,
            status: account.accountStatus,
            healthScore: score,
            isTokenExpired,
            tokenExpiresAt: account.tokenExpiresAt,
            message: messages.join(' | '),
            checkedAt: new Date().toISOString(),
        };
    }

    // ============ 工具方法 ============

    /** 脱敏账号：移除加密 token，替换为布尔标志位 */
    sanitize(account: PlatformAccountEntity): SanitizedAccount {
        const { accessToken, refreshToken, cookieData, ...safeFields } = account;
        return {
            ...safeFields,
            hasAccessToken: !!accessToken,
            hasRefreshToken: !!refreshToken,
            hasCookieData: !!cookieData,
        };
    }

    /** 写审计日志（失败不影响主流程） */
    private async writeAuditLog(
        userId: string,
        action: 'create' | 'update' | 'delete',
        entityType: string,
        entityId: string,
        afterData: Record<string, unknown>,
    ): Promise<void> {
        try {
            const log = this.auditRepo.create({
                userId,
                action,
                entityType,
                entityId,
                afterData,
            });
            await this.auditRepo.save(log);
        } catch (err) {
            this.logger.warn(`写入审计日志失败: ${(err as Error).message}`);
        }
    }
}
