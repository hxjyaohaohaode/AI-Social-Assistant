import { Injectable, Logger, ServiceUnavailableException, Inject } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_DEFAULT_CLIENT } from '../../../common/redis/redis.module';

/**
 * Refresh Token 黑名单服务（P1-07.3 / P1-07.4）— 基于 Redis 的 jti 撤销表。
 *
 * 设计意图：
 *   1. 轮换机制：每次 /auth/refresh 调用时，旧 refresh token 的 jti 加入黑名单，
 *      同时签发携带新 jti 的 refresh token，防止 refresh token 被盗后长期可用
 *   2. 登出撤销：用户主动登出时，将当前 refresh token 的 jti 加入黑名单，
 *      即使 token 未过期也无法再用于刷新 access token
 *   3. 存储策略：Redis 键 `auth:refresh:blacklist:{jti}`，TTL = refresh token 剩余有效期，
 *      过期条目由 Redis 自动清理，无需应用层定时任务
 *   4. fail-closed：Redis 不可达时所有校验/撤销操作抛 ServiceUnavailableException(503)，
 *      拒绝所有 refresh 请求，避免黑名单失效后旧 token 复活
 *
 * 为什么用 jti 而非 token 哈希：
 *   - jti 是 JWT 标准声明（RFC 7519 §4.1.7），唯一标识一个 token
 *   - 用 jti 作为键可在 verify 之前/之后灵活校验，且键长度固定（uuid）
 *   - 不需要在 Redis 中存储 token 哈希，降低敏感信息暴露面
 *
 * 与旧版（内存 Map）的差异：
 *   - 多实例部署共享黑名单（内存 Map 仅单实例有效）
 *   - 重启后黑名单不丢失（内存 Map 重启即清空）
 *   - 无需应用层定时清理（Redis TTL 自动过期）
 *
 * 信息时效：截至 2026-07-30
 * 来源：
 *   - OWASP JWT Cheat Sheet https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html
 *   - RFC 7519 §4.1.7 https://datatracker.ietf.org/doc/html/rfc7519#section-4.1.7
 *   - ioredis https://github.com/redis/ioredis
 */
@Injectable()
export class RefreshTokenBlacklistService {
    private readonly logger = new Logger(RefreshTokenBlacklistService.name);

    /** Redis 键前缀：auth:refresh:blacklist:{jti} */
    private static readonly KEY_PREFIX = 'auth:refresh:blacklist:';
    /** 黑名单条目值（仅用 EXISTS 判断，值无业务含义） */
    private static readonly BLACKLIST_VALUE = '1';
    /** TTL 下限（秒）：避免 expiresAt 与 now 极接近时 TTL=0 导致键立即过期 */
    private static readonly MIN_TTL_SECONDS = 1;

    constructor(
        @Inject(REDIS_DEFAULT_CLIENT) private readonly redis: Redis,
    ) {}

    /**
     * 将 refresh token 的 jti 加入黑名单（撤销）。
     *
     * @param jti JWT 的 jti 声明（唯一标识），由 generateTokens 在签发时写入
     * @param expiresAtMs token 的过期时间戳（ms），用于计算 TTL
     * @returns Promise<void>；Redis 不可达时抛 ServiceUnavailableException
     */
    async revoke(jti: string, expiresAtMs: number): Promise<void> {
        // 参数校验：jti 必填（trim 后非空），expiresAtMs 必须是有效时间戳
        // trim 检查防止传入纯空格字符串作为 jti（jti 应为 uuid，无前后空格）
        if (!jti || typeof jti !== 'string' || jti.trim().length === 0) {
            this.logger.warn('revoke 跳过：jti 为空');
            return;
        }
        // 已过期的 token 无需加入黑名单（自然失效），避免 Redis 写入无效键
        if (expiresAtMs <= Date.now()) {
            this.logger.debug(`revoke 跳过：jti ${jti} 已过期`);
            return;
        }

        // TTL = 剩余有效期（秒），下限 1 秒避免立即过期
        const ttlSeconds = Math.max(
            RefreshTokenBlacklistService.MIN_TTL_SECONDS,
            Math.floor((expiresAtMs - Date.now()) / 1000),
        );
        const key = `${RefreshTokenBlacklistService.KEY_PREFIX}${jti}`;

        try {
            // SET key value EX ttl：Redis 原子操作，过期自动清理
            await this.redis.set(
                key,
                RefreshTokenBlacklistService.BLACKLIST_VALUE,
                'EX',
                ttlSeconds,
            );
            this.logger.debug(
                `jti ${jti} 已加入黑名单，TTL ${ttlSeconds}s，过期于 ${new Date(expiresAtMs).toISOString()}`,
            );
        } catch (error) {
            // fail-closed：Redis 不可达时抛 503，拒绝 refresh 请求
            // 设计意图：宁可拒绝所有 refresh，也不允许黑名单失效后旧 token 复活
            this.logger.error(
                `refresh blacklist unavailable: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw new ServiceUnavailableException('refresh blacklist unavailable');
        }
    }

    /**
     * 原子轮换撤销（Task 5.1 修复：refresh 并发竞态）。
     *
     * 与 revoke 的差异：使用 SET ... EX ... NX（仅当键不存在时写入），
     * 返回"是否首次写入"。refresh 轮换路径必须以本方法判定：
     * EXISTS → SET 两步在并发下存在竞态窗口，两个并发请求都读到
     * EXISTS=0 后双双 SET 成功，同一 jti 被消费两次（轮换语义失效）。
     * NX 使"首次撤销"判定与写入在同一 Redis 原子操作内完成。
     *
     * @param jti JWT 的 jti 声明
     * @param expiresAtMs token 的过期时间戳（ms）
     * @returns true=首次撤销（调用方可继续签发新 token）；
     *          false=jti 已被撤销（并发请求已抢先轮换，调用方必须拒绝）
     * @throws ServiceUnavailableException Redis 不可达时抛出（fail-closed）
     */
    async revokeIfFirst(jti: string, expiresAtMs: number): Promise<boolean> {
        if (!jti || typeof jti !== 'string' || jti.trim().length === 0) {
            this.logger.warn('revokeIfFirst 跳过：jti 为空（按非首次处理，拒绝刷新）');
            return false;
        }
        if (expiresAtMs <= Date.now()) {
            this.logger.debug(`revokeIfFirst 跳过：jti ${jti} 已过期（按非首次处理）`);
            return false;
        }
        const ttlSeconds = Math.max(
            RefreshTokenBlacklistService.MIN_TTL_SECONDS,
            Math.floor((expiresAtMs - Date.now()) / 1000),
        );
        const key = `${RefreshTokenBlacklistService.KEY_PREFIX}${jti}`;
        try {
            // SET key value EX ttl NX：键已存在时返回 null（非首次），写入成功返回 'OK'
            const acquired = await this.redis.set(
                key,
                RefreshTokenBlacklistService.BLACKLIST_VALUE,
                'EX',
                ttlSeconds,
                'NX',
            );
            return acquired === 'OK';
        } catch (error) {
            this.logger.error(
                `refresh blacklist unavailable: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw new ServiceUnavailableException('refresh blacklist unavailable');
        }
    }
    /**
     * 检查 refresh token 的 jti 是否已被撤销（在黑名单中）。
     *
     * @param jti JWT 的 jti 声明
     * @returns true 表示已被撤销，false 表示仍有效
     * @throws ServiceUnavailableException Redis 不可达时抛出（fail-closed）
     */
    async isRevoked(jti: string): Promise<boolean> {
        // trim 检查防止传入纯空格字符串作为 jti
        if (!jti || typeof jti !== 'string' || jti.trim().length === 0) {
            // 缺少 jti 的 token 视为未撤销（让后续 verify/校验流程拒绝）
            return false;
        }
        const key = `${RefreshTokenBlacklistService.KEY_PREFIX}${jti}`;

        try {
            // EXISTS 返回 1（存在）或 0（不存在）
            const result = await this.redis.exists(key);
            return result === 1;
        } catch (error) {
            // fail-closed：Redis 不可达时抛 503，拒绝所有 refresh 请求
            this.logger.error(
                `refresh blacklist unavailable: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw new ServiceUnavailableException('refresh blacklist unavailable');
        }
    }
}
