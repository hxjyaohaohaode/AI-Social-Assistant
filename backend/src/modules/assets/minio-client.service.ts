import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Minio from 'minio';
import { MinioConfig } from '../../config/minio.config';

@Injectable()
export class MinioClientService implements OnModuleInit {
  private readonly logger = new Logger(MinioClientService.name);
  private client: Minio.Client;
  private readonly bucketName: string;

  constructor(private readonly configService: ConfigService) {
    const config = this.getMinioConfig();
    this.bucketName = config.bucketName;
    this.client = new Minio.Client({
      endPoint: config.endPoint,
      port: config.port,
      accessKey: config.accessKey,
      secretKey: config.secretKey,
      useSSL: config.useSSL,
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      const exists = await this.client.bucketExists(this.bucketName);
      if (!exists) {
        await this.client.makeBucket(this.bucketName);
        this.logger.log(`创建MinIO存储桶: ${this.bucketName}`);
      }
    } catch (error) {
      this.logger.warn(`MinIO初始化失败: ${(error as Error).message}`);
    }
  }

  async upload(
    objectName: string,
    buffer: Buffer,
    mimeType: string,
  ): Promise<string> {
    try {
      await this.client.putObject(this.bucketName, objectName, buffer, undefined, {
        'Content-Type': mimeType,
      });
      return this.getUrl(objectName);
    } catch (error) {
      this.logger.error(`上传文件到MinIO失败: ${(error as Error).message}`);
      throw error;
    }
  }

  async delete(objectName: string): Promise<void> {
    try {
      await this.client.removeObject(this.bucketName, objectName);
    } catch (error) {
      this.logger.error(`从MinIO删除文件失败: ${(error as Error).message}`);
      throw error;
    }
  }

  get proxyDownloads(): boolean {
    return this.configService.get<string>('MINIO_PROXY_DOWNLOADS') === 'true';
  }

  openStream(objectName: string) {
    return this.client.getObject(this.bucketName, objectName);
  }

  getUrl(objectName: string): string {
    if (this.proxyDownloads) {
      const library = objectName.startsWith('fixed-assets/') ? 'fixed' : 'library';
      return `/api/asset-files/${library}?key=${encodeURIComponent(objectName)}`;
    }
    const config = this.getMinioConfig();
    const protocol = config.useSSL ? 'https' : 'http';
    return `${protocol}://${config.endPoint}:${config.port}/${this.bucketName}/${objectName}`;
  }

  private getMinioConfig(): MinioConfig {
    return {
      endPoint: this.configService.get<string>('MINIO_ENDPOINT', 'localhost'),
      port: this.configService.get<number>('MINIO_PORT', 9000),
      accessKey: this.configService.get<string>('MINIO_ACCESS_KEY', 'minioadmin'),
      secretKey: this.configService.get<string>('MINIO_SECRET_KEY', ''),
      useSSL: this.configService.get<string>('MINIO_USE_SSL', 'false') === 'true',
      bucketName: this.configService.get<string>('MINIO_BUCKET_NAME', 'agent-assets'),
    };
  }
}
