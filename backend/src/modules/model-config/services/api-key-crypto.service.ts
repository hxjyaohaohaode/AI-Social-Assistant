/**
 * API Key 加密服务
 *
 * 设计意图：
 *   封装 SecurityService 的加解密能力，专门用于模型配置中心的
 *   API Key 加密存储。提供统一的密钥处理接口，支持：
 *   - 自定义 OpenAI 兼容 API 的密钥加密
 *   - 火山引擎等需要 AccessKey + SecretKey 的双密钥加密
 *   - 密钥解密供 ModelTestService 使用
 *
 * 信息时效：截至 2026-07-15
 */
import { Injectable, Logger } from '@nestjs/common';
import { SecurityService } from '../../matrix/services/security.service';

@Injectable()
export class ApiKeyCryptoService {
    private readonly logger = new Logger(ApiKeyCryptoService.name);

    constructor(private readonly securityService: SecurityService) { }

    /**
     * 加密单个 API Key
     * @param plaintext 明文 API Key
     * @returns 加密后的密文（格式：iv:authTag:encrypted）
     */
    encryptApiKey(plaintext: string): string {
        try {
            return this.securityService.encrypt(plaintext);
        } catch (error) {
            this.logger.error(`加密API Key失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /**
     * 解密 API Key
     * @param ciphertext 加密的 API Key
     * @returns 明文 API Key
     */
    decryptApiKey(ciphertext: string): string {
        try {
            return this.securityService.decrypt(ciphertext);
        } catch (error) {
            this.logger.error(`解密API Key失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /**
     * 加密 AccessKey + SecretKey 组合
     * 设计意图：火山引擎等 Provider 需要双密钥，组合存储为 "accessKey:secretKey"
     * @param accessKey Access Key
     * @param secretKey Secret Key
     * @returns 加密后的组合密文
     */
    encryptKeyPair(accessKey: string, secretKey: string): string {
        try {
            const combined = `${accessKey}:${secretKey}`;
            return this.securityService.encrypt(combined);
        } catch (error) {
            this.logger.error(`加密密钥对失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /**
     * 解密 AccessKey + SecretKey 组合
     * @param ciphertext 加密的组合密文
     * @returns 解密后的 { apiKey, apiSecret }
     */
    decryptKeyPair(ciphertext: string): { apiKey: string; apiSecret?: string } {
        try {
            const decrypted = this.securityService.decrypt(ciphertext);
            const parts = decrypted.split(':');
            return {
                apiKey: parts[0],
                apiSecret: parts.length > 1 ? parts[1] : undefined,
            };
        } catch (error) {
            this.logger.error(`解密密钥对失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /**
     * 安全解密：密文为空时返回空字符串，不抛异常
     * 设计意图：用于可选字段解密，避免空值导致业务中断
     */
    safeDecrypt(ciphertext: string | null | undefined): string {
        if (!ciphertext) return '';
        try {
            return this.securityService.decrypt(ciphertext);
        } catch (error) {
            this.logger.warn(`安全解密失败（返回空值）: ${(error as Error).message}`);
            return '';
        }
    }
}
