import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

@Injectable()
export class SecurityService {
  private readonly logger = new Logger(SecurityService.name);
  private readonly algorithm = 'aes-256-gcm';
  private readonly key: Buffer;

  constructor(private readonly configService: ConfigService) {
    // P1-06: Fail-Closed 密钥管理 — ENCRYPTION_KEY 缺失或 <32 字节即启动失败
    // 不允许默认空字符串回退，避免用空密钥派生 AES-256-GCM 密钥导致数据可被解密
    const encryptionKey = this.configService.get<string>('ENCRYPTION_KEY');
    if (!encryptionKey || encryptionKey.length < 32) {
      throw new Error('ENCRYPTION_KEY must be set and >=32 bytes');
    }
    this.key = crypto.scryptSync(encryptionKey, 'agentforce-salt', 32);
  }

  encrypt(plaintext: string): string {
    try {
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipheriv(this.algorithm, this.key, iv);
      let encrypted = cipher.update(plaintext, 'utf8', 'hex');
      encrypted += cipher.final('hex');
      const authTag = cipher.getAuthTag();
      return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
    } catch (error) {
      this.logger.error(`加密失败: ${(error as Error).message}`);
      throw error;
    }
  }

  decrypt(ciphertext: string | null | undefined): string {
    if (!ciphertext) {
      throw new Error('密文为空，无法解密');
    }
    try {
      const parts = ciphertext.split(':');
      if (parts.length !== 3) {
        throw new Error('密文格式错误');
      }
      const iv = Buffer.from(parts[0], 'hex');
      const authTag = Buffer.from(parts[1], 'hex');
      const encrypted = parts[2];
      const decipher = crypto.createDecipheriv(this.algorithm, this.key, iv);
      decipher.setAuthTag(authTag);
      let decrypted = decipher.update(encrypted, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (error) {
      this.logger.error(`解密失败: ${(error as Error).message}`);
      throw error;
    }
  }
}
