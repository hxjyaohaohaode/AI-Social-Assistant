/**
 * 阿里云 OSS 上传服务（P1-10.3 实化；2026-08-22 懒初始化重构）
 *
 * 设计意图：
 *   - 替换 smart-asset-library 中 uploadToOSS 返回 null 的占位逻辑
 *   - 懒初始化（fail-closed @ use-site）：OSS_* 配置缺失不再阻断进程启动，
 *     但任何实际读写调用都会抛出明确错误——保证"配置缺失"在真正用到 OSS 的
 *     功能路径上被发现，而不是让纯 MinIO/本地开发环境无法启动整个后端。
 *   - 所有调用方拿到的仍是真实的 OSS URL 或异常（绝不返回 null 占位）
 *
 * 配置项（来自环境变量）：
 *   - OSS_ACCESS_KEY_ID     使用时必填
 *   - OSS_ACCESS_KEY_SECRET 使用时必填
 *   - OSS_BUCKET            使用时必填
 *   - OSS_REGION            使用时必填（如 oss-cn-hangzhou）
 *   - OSS_ENDPOINT          可选，自定义端点（兼容 MinIO 等兼容 OSS 协议的服务）
 *
 * 信息时效：截至 2026-08-22
 */
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OSS = require('ali-oss');

/** 缩略图与原图 URL 拼接所需的基础路径 */
interface OssConfig {
    accessKeyId: string;
    accessKeySecret: string;
    bucket: string;
    region: string;
    endpoint?: string;
}

@Injectable()
export class OssService implements OnModuleInit {
    private readonly logger = new Logger(OssService.name);
    private client: OSS | null = null;
    private readonly config: OssConfig | null;

    constructor(private readonly configService: ConfigService) {
        const accessKeyId = this.configService.get<string>('OSS_ACCESS_KEY_ID');
        const accessKeySecret = this.configService.get<string>('OSS_ACCESS_KEY_SECRET');
        const bucket = this.configService.get<string>('OSS_BUCKET');
        const region = this.configService.get<string>('OSS_REGION');
        const endpoint = this.configService.get<string>('OSS_ENDPOINT');

        if (!accessKeyId || !accessKeySecret || !bucket || !region) {
            // 懒初始化：缺失配置仅降级告警，不阻断启动；
            // 后续 getClient() 在实际使用时 fail-closed 抛错。
            this.config = null;
            this.logger.warn(
                'OSS configuration incomplete: OSS_ACCESS_KEY_ID/OSS_ACCESS_KEY_SECRET/OSS_BUCKET/OSS_REGION not fully set. ' +
                    'OSS features are disabled until configured; any OSS operation will fail with an explicit error.',
            );
            return;
        }
        this.config = { accessKeyId, accessKeySecret, bucket, region, endpoint };
    }

    onModuleInit(): void {
        if (!this.config) {
            return; // 未配置时跳过客户端创建（懒初始化）
        }
        this.client = this.createClient();
        this.logger.log(`OSS 客户端已初始化: bucket=${this.config.bucket}, region=${this.config.region}`);
    }

    /** OSS 是否已完成配置（可用于健康检查/能力探测） */
    isConfigured(): boolean {
        return this.config !== null;
    }

    /** 获取 OSS 客户端；未配置时抛出明确错误（use-site fail-closed） */
    private getClient(): OSS {
        if (!this.client) {
            throw new Error(
                'OSS is not configured: set OSS_ACCESS_KEY_ID, OSS_ACCESS_KEY_SECRET, OSS_BUCKET, OSS_REGION to enable OSS features',
            );
        }
        return this.client;
    }

    private createClient(): OSS {
        const options: OSS.Options = {
            accessKeyId: this.config!.accessKeyId,
            accessKeySecret: this.config!.accessKeySecret,
            bucket: this.config!.bucket,
            region: this.config!.region,
        };
        if (this.config!.endpoint) {
            options.endpoint = this.config!.endpoint;
        }
        return new OSS(options);
    }

    /**
     * 上传文件到 OSS。
     *
     * @param buffer 文件内容
     * @param key 对象键（如 `smart-assets/{userId}/{uuid}.webp`）
     * @param mimeType MIME 类型
     * @returns 上传后的可访问 URL
     */
    async upload(buffer: Buffer, key: string, mimeType?: string): Promise<string> {
        try {
            const headers: Record<string, string> = {};
            if (mimeType) {
                headers['Content-Type'] = mimeType;
            }
            await this.getClient().put(key, buffer, { headers });
            return this.buildUrl(key);
        } catch (error) {
            this.logger.error(
                `OSS 上传失败: key=${key} error=${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /**
     * 删除 OSS 上的对象。
     *
     * 未配置 OSS 时静默返回（删除属于补偿性操作，目标对象本就不存在于 OSS）。
     */
    async delete(key: string): Promise<void> {
        if (!this.config || !this.client) {
            return;
        }
        try {
            await this.client.delete(key);
        } catch (error) {
            this.logger.warn(`OSS 删除失败（忽略）: key=${key} error=${(error as Error).message}`);
        }
    }

    /**
     * 构造对象的可访问 URL。
     *
     * 优先使用 endpoint，其次使用 region 拼接默认域名。
     */
    private buildUrl(key: string): string {
        if (this.config?.endpoint) {
            const endpoint = this.config.endpoint.replace(/^https?:\/\//, '');
            return `https://${this.config.bucket}.${endpoint}/${key}`;
        }
        return `https://${this.config!.bucket}.${this.config!.region}.aliyuncs.com/${key}`;
    }
}
