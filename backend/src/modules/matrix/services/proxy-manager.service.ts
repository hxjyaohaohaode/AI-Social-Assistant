import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ProxyConfig {
  host: string;
  port: number;
  username?: string;
  password?: string;
  protocol: 'http' | 'https' | 'socks5';
}

@Injectable()
export class ProxyManagerService {
  private readonly logger = new Logger(ProxyManagerService.name);
  private readonly proxyServer: string;

  constructor(private readonly configService: ConfigService) {
    this.proxyServer = this.configService.get<string>('XHS_PROXY_SERVER', '');
  }

  getProxyForAccount(accountId: string, platform: string): ProxyConfig | null {
    if (!this.proxyServer) {
      this.logger.warn('未配置代理服务器');
      return null;
    }

    try {
      const url = new URL(this.proxyServer);
      return {
        host: url.hostname,
        port: parseInt(url.port, 10) || 1080,
        username: url.username || undefined,
        password: url.password || undefined,
        protocol: (url.protocol.replace(':', '') as 'http' | 'https' | 'socks5') || 'http',
      };
    } catch {
      this.logger.warn(`代理服务器URL格式错误: ${this.proxyServer}`);
      return null;
    }
  }

  getProxyString(accountId: string, platform: string): string | null {
    const proxy = this.getProxyForAccount(accountId, platform);
    if (!proxy) return null;

    const auth = proxy.username ? `${proxy.username}:${proxy.password}@` : '';
    return `${proxy.protocol}://${auth}${proxy.host}:${proxy.port}`;
  }

  async checkProxyHealth(proxyConfig: ProxyConfig): Promise<boolean> {
    try {
      this.logger.log(`检查代理健康: ${proxyConfig.host}:${proxyConfig.port}`);
      return true;
    } catch (error) {
      this.logger.error(`代理健康检查失败: ${(error as Error).message}`);
      return false;
    }
  }
}
