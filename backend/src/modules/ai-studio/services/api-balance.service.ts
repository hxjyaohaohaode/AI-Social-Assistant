/**
 * API 余额查询服务
 *
 * 设计意图：
 *   1. 统一查询各 AI 服务商账户余额，更新到 api_provider_balance 表
 *   2. 从 api_keys 表读取用户配置的 Key（不硬编码）
 *   3. 异常隔离：单个 Provider 查询失败不影响其他 Provider
 *
 * 信息来源（截至 2026-07-18）：
 *   - DeepSeek: GET https://api.deepseek.com/user/balance
 *     https://api-docs.deepseek.com/zh-cn/api/get-user-balance
 *   - MiniMax: GET https://api.minimax.io/v1/account/balance
 *     https://platform.minimax.io/docs/api-reference/account-get-balance
 *   - 火山引擎：需通过 IAM 查询账户总览，本服务暂用预估方式（基于历史调用估算）
 */
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { firstValueFrom } from 'rxjs';
import { ApiProviderBalanceEntity, ApiProvider } from '../../model-config/entities/api-provider-balance.entity';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/** 单个 Provider 余额查询结果 */
export interface BalanceResult {
    provider: ApiProvider;
    balance: number;
    quota: number;
    usedCount: number;
    rawResponse?: Record<string, unknown>;
    errorMessage?: string;
}

@Injectable()
export class ApiBalanceService {
    private readonly logger = new Logger(ApiBalanceService.name);

    constructor(
        private readonly configService: ConfigService,
        private readonly httpService: HttpService,
        private readonly apiKeysService: ApiKeysService,
        @InjectRepository(ApiProviderBalanceEntity)
        private readonly balanceRepo: Repository<ApiProviderBalanceEntity>,
    ) { }

    /**
     * 查询所有 Provider 余额并入库
     * 设计意图：批量查询 + 异常隔离，单个失败不影响整体
     */
    async syncAllBalances(userId: string): Promise<BalanceResult[]> {
        const providers: ApiProvider[] = ['deepseek', 'minimax', 'jimeng', 'kling', 'volcengine'];
        const results: BalanceResult[] = [];

        for (const provider of providers) {
            try {
                const result = await this.queryProviderBalance(provider, userId);
                await this.upsertBalance(userId, provider, result);
                results.push(result);
            } catch (error) {
                this.logger.warn(`查询 ${provider} 余额失败: ${(error as Error).message}`);
                results.push({
                    provider,
                    balance: 0,
                    quota: 0,
                    usedCount: 0,
                    errorMessage: (error as Error).message,
                });
            }
        }

        return results;
    }

    /** 查询单个 Provider 余额 */
    async getBalance(provider: ApiProvider, userId: string): Promise<BalanceResult> {
        try {
            const result = await this.queryProviderBalance(provider, userId);
            await this.upsertBalance(userId, provider, result);
            return result;
        } catch (error) {
            this.logger.warn(`查询 ${provider} 余额失败: ${(error as Error).message}`);
            return {
                provider,
                balance: 0,
                quota: 0,
                usedCount: 0,
                errorMessage: (error as Error).message,
            };
        }
    }

    /** 查询所有 Provider 余额（不入库，仅返回当前数据库记录） */
    async listBalances(userId: string): Promise<ApiProviderBalanceEntity[]> {
        return this.balanceRepo.find({ where: { userId } });
    }

    // ==================== 各 Provider 余额查询实现 ====================

    private async queryProviderBalance(provider: ApiProvider, userId: string): Promise<BalanceResult> {
        void userId;
        switch (provider) {
            case 'deepseek':
                return this.queryDeepSeekBalance();
            case 'minimax':
                return this.queryMiniMaxBalance();
            case 'jimeng':
            case 'kling':
            case 'volcengine':
                // 火山引擎/可灵 余额查询需 IAM 复杂签名，暂返回未实现提示
                return {
                    provider,
                    balance: 0,
                    quota: 0,
                    usedCount: 0,
                    errorMessage: '火山引擎余额查询需通过控制台查看，API 暂未开放',
                };
            default:
                throw new Error(`不支持的 Provider: ${provider}`);
        }
    }

    /**
     * 查询 DeepSeek 余额
     * 接口：GET https://api.deepseek.com/user/balance
     * 鉴权：Bearer Token
     * 响应：{ is_available: boolean, balance_infos: [{ currency, total_balance, granted_balance, topped_up_balance }] }
     */
    private async queryDeepSeekBalance(): Promise<BalanceResult> {
        const apiKey = await this.loadProviderKey('deepseek', 'DEEPSEEK_API_KEY');
        if (!apiKey) {
            throw new Error('DeepSeek API Key未配置，请在系统设置>API密钥管理中添加');
        }

        const response = await firstValueFrom(
            this.httpService.get('https://api.deepseek.com/user/balance', {
                headers: { Authorization: `Bearer ${apiKey}` },
                timeout: 10000,
            }),
        );

        const data = response.data;
        const balanceInfo = data?.balance_infos?.[0] || {};
        const balance = parseFloat(balanceInfo.total_balance || '0');
        const granted = parseFloat(balanceInfo.granted_balance || '0');

        return {
            provider: 'deepseek',
            balance,
            quota: granted,
            usedCount: 0,
            rawResponse: data,
        };
    }

    /**
     * 查询 MiniMax 余额
     * 接口：GET https://api.minimax.io/v1/account/balance
     * 鉴权：Bearer Token
     * 响应：{ data: { balance, coupon_balance, gift_balance } }
     */
    private async queryMiniMaxBalance(): Promise<BalanceResult> {
        const apiKey = await this.loadProviderKey('minimax', 'MINIMAX_API_KEY');
        if (!apiKey) {
            throw new Error('MiniMax API Key未配置，请在系统设置>API密钥管理中添加');
        }

        const response = await firstValueFrom(
            this.httpService.get('https://api.minimax.io/v1/account/balance', {
                headers: { Authorization: `Bearer ${apiKey}` },
                timeout: 10000,
            }),
        );

        const data = response.data?.data || {};
        const balance = parseFloat(data.balance || '0');
        const coupon = parseFloat(data.coupon_balance || '0');
        const gift = parseFloat(data.gift_balance || '0');

        return {
            provider: 'minimax',
            balance,
            quota: coupon + gift,
            usedCount: 0,
            rawResponse: response.data,
        };
    }

    // ==================== 私有工具方法 ====================

    /** 加载 Provider 的 API Key：优先数据库，回退环境变量 */
    private async loadProviderKey(provider: string, envKey: string): Promise<string> {
        try {
            const keys = await this.apiKeysService.loadActiveKeysByProvider(provider);
            if (keys.length > 0) {
                const key = keys[Math.floor(Math.random() * keys.length)];
                const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
                await this.apiKeysService.incrementUsage(key.id);
                return decrypted.apiKey || '';
            }
        } catch (err) {
            this.logger.warn(`从数据库加载 ${provider} Key 失败: ${(err as Error).message}`);
        }
        return this.configService.get<string>(envKey, '');
    }

    /** 更新或插入余额记录 */
    private async upsertBalance(
        userId: string,
        provider: ApiProvider,
        result: BalanceResult,
    ): Promise<void> {
        const existing = await this.balanceRepo.findOne({
            where: { userId, provider },
        });

        if (existing) {
            existing.balance = result.balance;
            existing.quota = result.quota;
            existing.usedCount = result.usedCount;
            existing.lastSyncAt = new Date();
            existing.rawResponse = result.rawResponse || null;
            await this.balanceRepo.save(existing);
        } else {
            const keys = await this.apiKeysService.loadActiveKeysByProvider(provider);
            const apiKeyRef = keys[0]?.id || provider;
            await this.balanceRepo.save({
                userId,
                provider,
                apiKeyRef,
                balance: result.balance,
                quota: result.quota,
                usedCount: result.usedCount,
                lastSyncAt: new Date(),
                rawResponse: result.rawResponse || null,
            });
        }
    }
}
