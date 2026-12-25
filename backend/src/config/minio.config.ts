import { ConfigService } from '@nestjs/config';

export interface MinioConfig {
  endPoint: string;
  port: number;
  accessKey: string;
  secretKey: string;
  useSSL: boolean;
  bucketName: string;
}

export const getMinioConfig = (configService: ConfigService): MinioConfig => ({
  endPoint: configService.get<string>('MINIO_ENDPOINT', 'localhost'),
  port: configService.get<number>('MINIO_PORT', 9000),
  accessKey: configService.get<string>('MINIO_ACCESS_KEY', 'minioadmin'),
  secretKey: configService.get<string>('MINIO_SECRET_KEY', ''),
  useSSL: configService.get<string>('MINIO_USE_SSL', 'false') === 'true',
  bucketName: configService.get<string>('MINIO_BUCKET_NAME', 'agent-assets'),
});
