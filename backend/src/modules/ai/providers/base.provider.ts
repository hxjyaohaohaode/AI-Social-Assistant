/**
 * Provider 基类：封装跨 Provider 共享的通用逻辑
 *
 * 设计意图：
 *   1. 避免 23 个 Provider 重复实现 API Key 加载、熔断器、错误格式化等代码
 *   2. 子类只需关注厂商特有的请求/响应格式与业务逻辑
 *   3. 通过 protected readonly 字段向子类暴露通用工具
 *
 * 信息来源：项目既有 DeepSeekProvider / MiMoProvider / KlingProvider 实现
 */
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { CircuitBreaker } from '../../../common/circuit-breaker/circuit-breaker.service';
import { ApiKeysService } from '../../api-keys/api-keys.service';

/** Provider 子类构造所需的基础依赖 */
export interface BaseProviderDeps {
    configService: ConfigService;
    httpService: HttpService;
    apiKeysService: ApiKeysService;
}

/**
 * 所有 Provider 的基类
 *
 * 设计取舍：
 *   - 不强制子类继承该基类（保留灵活性），但强烈推荐继承以避免代码重复
 *   - 子类继承后仍需在构造函数中调用 super(deps) 并设置 readonly 字段
 */
export abstract class BaseProvider {
    protected readonly logger: Logger;
    protected readonly circuitBreaker = new CircuitBreaker();
    protected readonly configService: ConfigService;
    protected readonly httpService: HttpService;
    protected readonly apiKeysService: ApiKeysService;

    constructor(deps: BaseProviderDeps, loggerContext: string) {
        this.configService = deps.configService;
        this.httpService = deps.httpService;
        this.apiKeysService = deps.apiKeysService;
        this.logger = new Logger(loggerContext);
    }

    /**
     * 从数据库加载活跃 API Key，失败时回退到环境变量
     *
     * 设计意图：
     *   1. 优先使用数据库存储的 Key（支持多 Key 轮询、用量统计、加密存储）
     *   2. 数据库 Key 失败时降级到 .env，保证最小可用性
     *   3. 多 Key 时随机选择，实现简单负载均衡
     *
     * @param provider 用于在数据库中查询的 provider 标识
     * @param envKey 环境变量名（如 'DEEPSEEK_API_KEY'）
     * @returns 解密后的 API Key 字符串，未配置时返回空串
     */
    protected async loadApiKey(provider: string, envKey: string): Promise<string> {
        try {
            const keys = await this.apiKeysService.loadActiveKeysByProvider(provider);
            if (keys.length > 0) {
                const key = keys[Math.floor(Math.random() * keys.length)];
                const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
                await this.apiKeysService.incrementUsage(key.id);
                return decrypted.apiKey || '';
            }
        } catch (err) {
            this.logger.warn(
                `从数据库加载 ${provider} Key 失败，回退到环境变量: ${(err as Error).message}`,
            );
        }
        return this.configService.get<string>(envKey, '');
    }

    /**
     * 统一的错误日志格式化
     *
     * 设计意图：厂商 API 错误响应结构各异，统一格式化避免日志可读性下降
     */
    protected formatError(error: unknown, action: string): Error {
        const errResponse = (
            error as { response?: { data?: unknown } }
        )?.response?.data;
        const message =
            typeof errResponse === 'string'
                ? errResponse
                : errResponse
                    ? JSON.stringify(errResponse)
                    : error instanceof Error
                        ? error.message
                        : String(error);
        this.logger.error(`${action} 失败: ${message}`);
        return new Error(`${action}: ${message}`);
    }
}
