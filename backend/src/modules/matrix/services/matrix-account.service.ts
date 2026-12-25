import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { PlatformAccountEntity, AccountBindingType } from '../entities/platform-account.entity';
import { SecurityService } from './security.service';
import { DouyinOAuthService } from './douyin-oauth.service';
import { MatrixOperationLogService } from './matrix-operation-log.service';

/**
 * 脱敏后的平台账号类型。
 *
 * P1 安全修复：移除 accessToken/refreshToken/cookieData（即使加密也不应返回前端），
 * 替换为 hasAccessToken/hasRefreshToken/hasCookieData 布尔标志位，
 * 让前端可判断账号的"绑定方式"（OAuth vs Cookie）而不暴露凭证本体。
 */
export type SanitizedPlatformAccount = Omit<
    PlatformAccountEntity,
    'accessToken' | 'refreshToken' | 'cookieData'
> & {
    hasAccessToken: boolean;
    hasRefreshToken: boolean;
    hasCookieData: boolean;
};

/**
 * 矩阵账号管理子服务
 *
 * 职责：
 *   - 账号 CRUD（createAccount / findAllAccounts / findAccountById / updateAccount / removeAccount）
 *   - 异常账号数量统计（getAbnormalAccountCount）
 *   - 凭证绑定与解绑（bindCookie / bindOAuth / unbindAccount）
 *   - 账号脱敏（sanitizeAccount）
 *   - Token 解密（decryptToken）
 *
 * 设计意图：从 MatrixService 中拆分"账号管理"相关逻辑，主 Service 仅负责协调。
 * 凭证加解密依赖 SecurityService；OAuth code 换 token 依赖 DouyinOAuthService；
 * 关键操作（创建/更新/绑定/解绑/删除）均通过 MatrixOperationLogService 写入操作日志。
 */
/** 归属校验用的最小 actor 结构（JwtStrategy 注入的 AuthenticatedUser 天然满足） */
export interface MatrixActor {
    id: string;
    /** 角色 code 数组，含 'super_admin' 时旁路归属校验 */
    roleCodes?: string[];
}

@Injectable()
export class MatrixAccountService {
    private readonly logger = new Logger(MatrixAccountService.name);

    /**
     * 2026-08-23 mass assignment 修复：
     * 创建/更新仅接受显式白名单字段。healthScore/accountStatus/followerCount/lastSyncAt/
     * bindingType 等由健康检查、同步与绑定流程服务端推导，禁止客户端直写；
     * createdBy 恒取当前登录用户；platform 创建后不可改（防止篡改账号身份）。
     */
    private static readonly CREATE_WHITELIST = [
        'platform',
        'platformUserId',
        'platformUsername',
        'displayName',
        'avatarUrl',
        'accessToken',
        'refreshToken',
        'cookieData',
        'tokenExpiresAt',
        'groupId',
        'proxyConfig',
        'metadata',
    ] as const;

    private static readonly UPDATE_WHITELIST = [
        'platformUsername',
        'displayName',
        'avatarUrl',
        'accessToken',
        'refreshToken',
        'cookieData',
        'tokenExpiresAt',
        'groupId',
        'proxyConfig',
        'metadata',
    ] as const;

    constructor(
        @InjectRepository(PlatformAccountEntity)
        private readonly accountRepo: Repository<PlatformAccountEntity>,
        private readonly securityService: SecurityService,
        private readonly douyinOAuthService: DouyinOAuthService,
        private readonly operationLogService: MatrixOperationLogService,
        private readonly httpService: HttpService,
        private readonly configService: ConfigService,
    ) { }

    /**
     * Cookie 池贯通桥（2026-08-25 链路断裂修复）：
     * NestJS platform_accounts.cookie_data 与 Python cookies 表是两套独立存储——
     * 此前前端"绑定 Cookie"只写 NestJS 侧，Python 发布/采集轨（sau 上传器、
     * 爬虫）从自己的 cookies 表取数，永远拿不到用户绑定的 Cookie。
     * 现于绑定成功后 best-effort 推送原始 Cookie 到 Python POST /cookies
     *（Python 侧独立 AES-GCM 加密落库）；失败仅告警不阻断 NestJS 绑定。
     */
    private async forwardCookieToPythonBridge(platform: string, account: string, cookieData: string): Promise<void> {
        try {
            const configured = this.configService.get<string>('COOKIE_AUTO_BASE_URL')?.trim();
            const hostPort = this.configService.get<string>('COOKIE_AUTO_HOSTPORT')?.trim();
            const base = configured || (hostPort ? `http://${hostPort}` : 'http://localhost:8100');
            const token = this.configService.get<string>('COOKIE_AUTO_INTERNAL_TOKEN');
            if (!token) {
                this.logger.warn('Cookie 池贯通跳过：COOKIE_AUTO_INTERNAL_TOKEN 未配置');
                return;
            }
            await this.httpService.axiosRef.post(
                `${base}/cookies`,
                { platform, account, cookie_json: cookieData },
                {
                    timeout: 8000,
                    headers: { 'X-Internal-Token': token, 'Content-Type': 'application/json' },
                },
            );
            this.logger.log(`Cookie 已同步至 Python 池: platform=${platform}, account=${account}`);
        } catch (err) {
            this.logger.warn(
                `Cookie 同步 Python 池失败（不阻断绑定，发布/采集前请通过扫码登录导入）: ${(err as Error).message}`,
            );
        }
    }

    // ===== 归属校验（2026-08-23 IDOR 修复） =====

    private isSuperAdmin(actor?: MatrixActor): boolean {
        return !!actor?.roleCodes?.includes('super_admin');
    }

    /** PlatformAccountEntity.createdBy 必须等于 actor.id；super_admin 旁路；未传 actor 视为系统内部调用 */
    private assertOwnership(account: PlatformAccountEntity, actor?: MatrixActor): void {
        if (!actor || this.isSuperAdmin(actor)) return;
        if (account.createdBy !== actor.id) {
            throw new ForbiddenException('无权操作他人的平台账号');
        }
    }

    /** 白名单挑字段：仅保留允许客户端写入的键 */
    private pickFields(
        data: Record<string, unknown>,
        whitelist: readonly string[],
    ): Partial<PlatformAccountEntity> {
        const picked: Record<string, unknown> = {};
        for (const field of whitelist) {
            if (data[field] !== undefined) picked[field] = data[field];
        }
        return picked as Partial<PlatformAccountEntity>;
    }

    /** 凭证字段加密：明文 → 密文；已是密文（iv:tag:cipher hex 格式）则原样保留 */
    private encryptCredentials<T extends Partial<PlatformAccountEntity>>(data: T): T {
        const credentialFields = ['accessToken', 'refreshToken', 'cookieData'] as const;
        for (const field of credentialFields) {
            const value = data[field];
            if (typeof value === 'string' && value && !this.isEncrypted(value)) {
                data[field] = this.securityService.encrypt(value);
            }
        }
        return data;
    }

    /** AES-256-GCM 密文格式判定：iv(16B):authTag(16B):cipher 均为 hex */
    private isEncrypted(value: string): boolean {
        return /^[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]+$/.test(value);
    }

    async createAccount(
        data: Partial<PlatformAccountEntity>,
        userId: string,
    ): Promise<PlatformAccountEntity> {
        try {
            const picked = this.pickFields(data as Record<string, unknown>, MatrixAccountService.CREATE_WHITELIST);
            if (!picked.platform) {
                throw new BadRequestException('platform 必填');
            }
            this.encryptCredentials(picked);
            // Task 18.1：根据凭证自动推断绑定方式
            picked.bindingType = this.inferBindingType(picked);
            const account = this.accountRepo.create({ ...picked, createdBy: userId });
            const saved = await this.accountRepo.save(account);
            await this.operationLogService.writeOperationLog(saved, 'login', 'success', '创建/绑定账号成功', userId);
            return saved;
        } catch (error) {
            this.logger.error(`创建账号失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    async findAllAccounts(
        page = 1,
        limit = 20,
        platform?: string,
        filters?: { status?: string; groupId?: string; keyword?: string },
        actor?: MatrixActor,
    ): Promise<{ items: PlatformAccountEntity[]; total: number }> {
        try {
            const qb = this.accountRepo.createQueryBuilder('a');
            // 2026-08-23 IDOR 修复：非 super_admin 仅见本人创建的账号
            if (actor && !this.isSuperAdmin(actor)) {
                qb.andWhere('a.createdBy = :userId', { userId: actor.id });
            }
            if (platform) {
                qb.andWhere('a.platform = :platform', { platform });
            }
            if (filters?.status) {
                qb.andWhere('a.accountStatus = :status', { status: filters.status });
            }
            if (filters?.groupId) {
                qb.andWhere('a.groupId = :groupId', { groupId: filters.groupId });
            }
            if (filters?.keyword) {
                qb.andWhere('(a.platformUsername LIKE :keyword OR a.displayName LIKE :keyword)', {
                    keyword: `%${filters.keyword}%`,
                });
            }
            qb.orderBy('a.createdAt', 'DESC')
                .skip((page - 1) * limit)
                .take(limit);
            const [items, total] = await qb.getManyAndCount();
            return { items, total };
        } catch (error) {
            this.logger.error(`查询账号列表失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /**
     * 按 id 查询账号。actor 传入时做归属校验（非 owner 一律 ForbiddenException，
     * super_admin 旁路）；不传 actor 视为系统内部调用（健康检查/同步/OAuth 刷新）。
     */
    async findAccountById(id: string, actor?: MatrixActor): Promise<PlatformAccountEntity> {
        try {
            const account = await this.accountRepo.findOne({ where: { id } });
            if (!account) {
                throw new NotFoundException(`账号 ${id} 不存在`);
            }
            this.assertOwnership(account, actor);
            return account;
        } catch (error) {
            if (error instanceof NotFoundException) throw error;
            this.logger.error(`查询账号详情失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /**
     * 统计用户异常账号数量
     * 异常定义为 accountStatus != 'active'（含 expired/disabled/banned/warning）
     */
    async getAbnormalAccountCount(userId: string): Promise<number> {
        try {
            return this.accountRepo
                .createQueryBuilder('a')
                .where('a.createdBy = :userId', { userId })
                .andWhere('a.accountStatus != :status', { status: 'active' })
                .getCount();
        } catch (error) {
            this.logger.error(`查询异常账号数量失败: ${(error as Error).message}`, (error as Error).stack);
            return 0;
        }
    }

    /**
     * 脱敏账号信息，移除敏感字段（accessToken/refreshToken/cookieData），
     * 替换为布尔标志位 hasAccessToken/hasRefreshToken/hasCookieData。
     *
     * P1 安全修复：Controller 层在返回账号给前端前必须调用此方法。
     */
    sanitizeAccount(account: PlatformAccountEntity): SanitizedPlatformAccount {
        const { accessToken, refreshToken, cookieData, ...safeFields } = account;
        return {
            ...safeFields,
            hasAccessToken: !!accessToken,
            hasRefreshToken: !!refreshToken,
            hasCookieData: !!cookieData,
        };
    }

    /**
     * 更新账号信息。
     * 2026-08-23 修复：归属校验 + 白名单字段更新（不再 Object.assign 整个客户端载荷）；
     * 凭证统一走加密路径；bindingType 由服务端按凭证变化重新推断。
     */
    async updateAccount(
        id: string,
        data: Partial<PlatformAccountEntity>,
        actor?: MatrixActor,
    ): Promise<PlatformAccountEntity> {
        try {
            const account = await this.findAccountById(id, actor);
            const picked = this.pickFields(data as Record<string, unknown>, MatrixAccountService.UPDATE_WHITELIST);
            this.encryptCredentials(picked);
            // Task 18.1：若凭证发生变化，重新推断绑定方式
            if (picked.accessToken !== undefined || picked.cookieData !== undefined) {
                picked.bindingType = this.inferBindingType({ ...account, ...picked });
            }
            Object.assign(account, picked);
            const saved = await this.accountRepo.save(account);
            await this.operationLogService.writeOperationLog(saved, 'sync', 'success', '更新账号信息成功', actor?.id);
            return saved;
        } catch (error) {
            if (error instanceof NotFoundException) throw error;
            this.logger.error(`更新账号失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    /**
     * Task 18.1: 绑定 Cookie。
     * 加密存储 Cookie 并更新 bindingType（2026-08-23：归属校验，operatorId 取自 actor）。
     */
    async bindCookie(accountId: string, cookieData: string, actor?: MatrixActor): Promise<void> {
        const account = await this.findAccountById(accountId, actor);
        account.cookieData = this.securityService.encrypt(cookieData);
        account.bindingType = 'cookie';
        account.accountStatus = 'active';
        account.lastSyncAt = new Date();
        await this.accountRepo.save(account);
        await this.operationLogService.writeOperationLog(account, 'login', 'success', 'Cookie 绑定成功', actor?.id);
        // 链路贯通（2026-08-25）：同步推送至 Python cookie 池，供发布/采集轨消费
        await this.forwardCookieToPythonBridge(account.platform, account.platformUsername || account.displayName || account.id, cookieData);
    }

    /**
     * Task 18.1: 通过 OAuth code 绑定账号（2026-08-23：归属校验）。
     */
    async bindOAuth(
        accountId: string,
        code: string,
        actor?: MatrixActor,
    ): Promise<{ accountId: string; platform: string; message: string }> {
        const account = await this.findAccountById(accountId, actor);
        if (account.platform !== 'douyin') {
            throw new BadRequestException(`平台 ${account.platform} 暂不支持 OAuth code 绑定`);
        }
        const tokenData = await this.douyinOAuthService.handleCallback(code);
        account.accessToken = this.securityService.encrypt(tokenData.accessToken);
        account.refreshToken = this.securityService.encrypt(tokenData.refreshToken);
        account.tokenExpiresAt = new Date(Date.now() + tokenData.expiresIn * 1000);
        account.platformUserId = account.platformUserId || tokenData.openId;
        account.bindingType = 'oauth';
        account.accountStatus = 'active';
        account.lastSyncAt = new Date();
        await this.accountRepo.save(account);
        await this.operationLogService.writeOperationLog(account, 'login', 'success', 'OAuth 授权绑定成功', actor?.id);
        return { accountId: account.id, platform: account.platform, message: 'OAuth 绑定成功' };
    }

    /**
     * Task 18.1: 解绑账号凭证。
     * 清除 Cookie/accessToken/refreshToken，bindingType 回退为 manual。
     * 不删除账号本身，保留基本信息供后续重新绑定。
     * 2026-08-23：归属校验，operatorId 取自 actor。
     */
    async unbindAccount(accountId: string, actor?: MatrixActor): Promise<void> {
        const account = await this.findAccountById(accountId, actor);
        account.cookieData = null;
        account.accessToken = null;
        account.refreshToken = null;
        account.tokenExpiresAt = null;
        account.bindingType = 'manual';
        account.accountStatus = 'disabled';
        account.healthScore = Math.min(account.healthScore, 30);
        await this.accountRepo.save(account);
        await this.operationLogService.writeOperationLog(account, 'sync', 'success', '账号凭证已解绑', actor?.id);
    }

    /**
     * Task 18.1: 根据凭证自动推断绑定方式。
     */
    private inferBindingType(data: Partial<PlatformAccountEntity>): AccountBindingType {
        if (data.accessToken) return 'oauth';
        if (data.cookieData) return 'cookie';
        return 'manual';
    }

    /**
     * 删除账号（2026-08-23 IDOR 修复：归属校验）
     */
    async removeAccount(id: string, actor?: MatrixActor): Promise<void> {
        try {
            const account = await this.findAccountById(id, actor);
            await this.accountRepo.remove(account);
            // 修复1：记录删除账号操作日志（账号已删除，需手动构造昵称）
            await this.operationLogService.writeOperationLog(
                account,
                'sync',
                'success',
                '解绑/删除账号成功',
            );
        } catch (error) {
            if (error instanceof NotFoundException) throw error;
            this.logger.error(`删除账号失败: ${(error as Error).message}`, (error as Error).stack);
            throw error;
        }
    }

    decryptToken(encrypted: string): string {
        return this.securityService.decrypt(encrypted);
    }

    /**
     * 直接持久化账号实体
     *
     * 设计意图：供 MatrixHealthService 等子 Service 在更新账号状态时使用。
     * 2026-08-23 加密口径统一：与 updateAccount 一致——持久化前对明文凭证补加密
     * （已加密的 iv:tag:cipher 密文原样保留），修复"明文直存跳过加密"的口径分裂。
     */
    async persistAccount(account: PlatformAccountEntity): Promise<PlatformAccountEntity> {
        this.encryptCredentials(account);
        return this.accountRepo.save(account);
    }
}
