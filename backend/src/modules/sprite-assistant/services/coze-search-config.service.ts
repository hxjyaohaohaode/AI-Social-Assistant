import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { CozeConfigEntity } from '../entities/coze-config.entity';
import {
    CozePlatform,
    UpdateCozeConfigDto,
    CozeConfigResponseDto,
} from '../dto/coze-search.dto';

/**
 * Coze 配置与加解密子服务
 *
 * 职责：
 *   - 单例配置记录的读写（getConfig / getConfigForClient / updateConfig）
 *   - API Token 的解密与回退（resolveApiToken）
 *   - 工作流 ID 的解析与回退（resolveWorkflowId）
 *   - AES-256-GCM 加解密 + Token 掩码
 *
 * 设计意图：从 CozeSearchService 中拆分"配置与密钥管理"逻辑，
 *           加解密密钥在构造函数中初始化一次，全模块共享。
 *
 * 信息来源：Coze 官方文档 https://docs.coze.cn/developer_guides/workflow_run
 */
@Injectable()
export class CozeSearchConfigService {
    private readonly logger = new Logger(CozeSearchConfigService.name);
    private readonly encryptionKey: Buffer;
    /** Coze API 基础地址（含版本前缀） */
    private readonly baseUrl: string;

    /** 平台 → 环境变量工作流 ID 的映射（配置数据库未配置时的回退） */
    private readonly workflowIdEnvMap: Record<CozePlatform, string> = {
        xiaohongshu: 'COZE_XIAOHONGSHU_WORKFLOW_ID',
        douyin: 'COZE_DOUYIN_WORKFLOW_ID',
        web: 'COZE_WEB_HOTSPOT_WORKFLOW_ID',
    };

    constructor(
        @InjectRepository(CozeConfigEntity)
        private readonly configRepo: Repository<CozeConfigEntity>,
        private readonly configService: ConfigService,
    ) {
        const encKey =
            this.configService.get<string>('ENCRYPTION_KEY', '') ||
            'fallback-dev-key-not-for-production-32b!';
        // AES-256 需 32 字节密钥；不足时哈希派生，保证开发环境可用
        this.encryptionKey =
            encKey.length === 32
                ? Buffer.from(encKey, 'utf8')
                : crypto.createHash('sha256').update(encKey).digest();
        this.baseUrl = this.configService.get<string>(
            'COZE_BASE_URL',
            'https://api.coze.cn/v1',
        );
    }

    /**
     * 获取 Coze API 基础地址
     */
    getBaseUrl(): string {
        return this.baseUrl;
    }

    /**
     * 获取单例配置记录，不存在时返回 null
     */
    async getConfig(): Promise<CozeConfigEntity | null> {
        return this.configRepo.findOne({ where: { key: 'default' } });
    }

    /**
     * 获取已解密的 API Token
     * 优先级：数据库加密存储 > 环境变量 COZE_ACCESS_TOKEN
     */
    async resolveApiToken(): Promise<string> {
        const config = await this.getConfig();
        if (config?.apiToken) {
            const decrypted = this.decrypt(config.apiToken);
            if (decrypted) return decrypted;
        }
        return this.configService.get<string>('COZE_ACCESS_TOKEN', '');
    }

    /**
     * 获取指定平台的工作流 ID
     * 优先级：数据库配置 > 环境变量
     */
    async resolveWorkflowId(platform: CozePlatform): Promise<string> {
        const config = await this.getConfig();
        const fromDb =
            platform === 'xiaohongshu'
                ? config?.xiaohongshuWorkflowId
                : platform === 'douyin'
                    ? config?.douyinWorkflowId
                    : config?.webHotspotWorkflowId;
        if (fromDb) return fromDb;
        return this.configService.get<string>(this.workflowIdEnvMap[platform], '');
    }

    /**
     * 获取配置（脱敏后返回前端）
     */
    async getConfigForClient(): Promise<CozeConfigResponseDto> {
        const config = await this.getConfig();
        const token = await this.resolveApiToken();
        return {
            enabled: config?.enabled ?? true,
            xiaohongshuWorkflowId: config?.xiaohongshuWorkflowId ?? '',
            douyinWorkflowId: config?.douyinWorkflowId ?? '',
            webHotspotWorkflowId: config?.webHotspotWorkflowId ?? '',
            apiTokenMasked: token ? this.maskToken(token) : '',
            hasToken: Boolean(token),
            createdAt: config?.createdAt ?? new Date(0),
            updatedAt: config?.updatedAt ?? new Date(0),
        };
    }

    /**
     * 更新配置
     * - apiToken 为空字符串时不更新（前端回显时空字段不覆盖原值）
     * - apiToken 非空时加密存储
     */
    async updateConfig(dto: UpdateCozeConfigDto): Promise<CozeConfigResponseDto> {
        let config = await this.getConfig();
        if (!config) {
            config = this.configRepo.create({
                key: 'default',
                enabled: true,
            });
        }

        if (dto.apiToken !== undefined && dto.apiToken !== '') {
            config.apiToken = this.encrypt(dto.apiToken);
        }
        if (dto.xiaohongshuWorkflowId !== undefined) {
            config.xiaohongshuWorkflowId = dto.xiaohongshuWorkflowId || null;
        }
        if (dto.douyinWorkflowId !== undefined) {
            config.douyinWorkflowId = dto.douyinWorkflowId || null;
        }
        if (dto.webHotspotWorkflowId !== undefined) {
            config.webHotspotWorkflowId = dto.webHotspotWorkflowId || null;
        }
        if (dto.enabled !== undefined) {
            config.enabled = dto.enabled;
        }

        await this.configRepo.save(config);
        this.logger.log('Coze 配置已更新');
        return this.getConfigForClient();
    }

    // -------------------- 加解密 --------------------

    /**
     * AES-256-GCM 加密
     * 输出格式："iv:authTag:ciphertext"（均为 hex 编码）
     */
    encrypt(plaintext: string): string {
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
        const encrypted = Buffer.concat([
            cipher.update(plaintext, 'utf8'),
            cipher.final(),
        ]);
        const authTag = cipher.getAuthTag();
        return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
    }

    /**
     * AES-256-GCM 解密
     * 输入格式："iv:authTag:ciphertext"
     * 解密失败（密文被篡改 / 密钥错误）返回 null
     */
    decrypt(ciphertext: string): string | null {
        try {
            const parts = ciphertext.split(':');
            if (parts.length !== 3) return null;
            const iv = Buffer.from(parts[0], 'hex');
            const authTag = Buffer.from(parts[1], 'hex');
            const encrypted = Buffer.from(parts[2], 'hex');
            const decipher = crypto.createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
            decipher.setAuthTag(authTag);
            const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
            return decrypted.toString('utf8');
        } catch (error) {
            this.logger.error(`Coze token 解密失败: ${(error as Error).message}`);
            return null;
        }
    }

    /**
     * Token 掩码：保留前 4 和后 4 字符，中间用 **** 替代
     */
    maskToken(token: string): string {
        if (token.length <= 8) return '****';
        return `${token.slice(0, 4)}****${token.slice(-4)}`;
    }
}
