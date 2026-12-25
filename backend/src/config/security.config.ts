import { ConfigService } from '@nestjs/config';

export interface SecurityConfig {
  jwtSecret: string;
  jwtRefreshSecret: string;
  jwtExpiration: string;
  jwtRefreshExpiration: string;
  cookieEncryptionKey: string;
  encryptionKey: string;
}

export const getSecurityConfig = (configService: ConfigService): SecurityConfig => {
  const jwtSecret = configService.get<string>('JWT_SECRET', '');
  if (!jwtSecret) {
    throw new Error('JWT_SECRET 未配置！请在 .env 文件中设置 JWT_SECRET。');
  }

  const encryptionKey = configService.get<string>('ENCRYPTION_KEY', '');
  if (!encryptionKey) {
    throw new Error('ENCRYPTION_KEY 未配置！请在 .env 文件中设置 ENCRYPTION_KEY。');
  }

  return {
    jwtSecret,
    jwtRefreshSecret: configService.get<string>('JWT_REFRESH_SECRET', ''),
    jwtExpiration: configService.get<string>('JWT_EXPIRATION', '15m'),
    jwtRefreshExpiration: configService.get<string>('JWT_REFRESH_EXPIRATION', '7d'),
    cookieEncryptionKey: configService.get<string>('COOKIE_ENCRYPTION_KEY', ''),
    encryptionKey,
  };
};
