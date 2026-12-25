import { Injectable, Logger, BadRequestException, Inject, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { createHmac, timingSafeEqual } from 'crypto';
import { SettingsService } from '../../settings/settings.service';

@Injectable()
export class DouyinOAuthService {
  private readonly logger = new Logger(DouyinOAuthService.name);
  private clientKey: string;
  private clientSecret: string;
  private redirectUri: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    @Inject(forwardRef(() => SettingsService))
    private readonly settingsService: SettingsService,
  ) {
    this.clientKey = this.configService.get<string>('DOUYIN_CLIENT_KEY', '');
    this.clientSecret = this.configService.get<string>('DOUYIN_CLIENT_SECRET', '');
    this.redirectUri = this.configService.get<string>(
      'DOUYIN_REDIRECT_URI',
      'http://localhost:3002/api/matrix/oauth/douyin/callback',
    );

    if (!this.clientKey || !this.clientSecret) {
      this.logger.warn(
        '抖音OAuth密钥未配置！请在 .env 文件中设置 DOUYIN_CLIENT_KEY 和 DOUYIN_CLIENT_SECRET，或在系统设置>平台集成中配置。' +
        '获取方式：登录 https://developer.open-douyin.com/ 创建应用',
      );
    }
  }

  /**
   * OAuth state 签名密钥
   * 优先使用专用密钥，回退到 JWT_SECRET，确保多实例部署下密钥一致
   */
  private get oauthStateSecret(): string {
    return (
      this.configService.get<string>('OAUTH_STATE_SECRET') ||
      this.configService.get<string>('JWT_SECRET', 'shunshi-oauth-state-fallback-key')
    );
  }

  /**
   * 生成安全的 OAuth state 参数
   * 格式：userId.timestamp.signature
   * 设计意图：防止 CSRF 攻击，state 不可伪造且 10 分钟内有效
   */
  generateSecureState(userId: string): string {
    const timestamp = Date.now();
    const payload = `${userId}.${timestamp}`;
    const signature = this.signState(payload);
    return `${payload}.${signature}`;
  }

  /**
   * 验证 OAuth state 参数
   * 校验签名有效性 + 时间窗口（10 分钟内有效）
   */
  verifySecureState(state: string): { valid: boolean; userId?: string; reason?: string } {
    const parts = state.split('.');
    if (parts.length !== 3) {
      return { valid: false, reason: 'state格式无效' };
    }

    const [userId, timestampStr, signature] = parts;
    const timestamp = parseInt(timestampStr, 10);

    if (isNaN(timestamp) || !userId) {
      return { valid: false, reason: 'state内容无效' };
    }

    // 时效校验：10 分钟内有效
    const elapsed = Date.now() - timestamp;
    if (elapsed > 10 * 60 * 1000) {
      return { valid: false, reason: 'state已过期' };
    }
    if (elapsed < -60 * 1000) {
      return { valid: false, reason: 'state时间异常' };
    }

    // 签名校验（恒定时间比较防时序攻击）
    const expectedSignature = this.signState(`${userId}.${timestamp}`);
    if (!this.safeCompare(signature, expectedSignature)) {
      return { valid: false, reason: 'state签名无效' };
    }

    return { valid: true, userId };
  }

  private signState(payload: string): string {
    return createHmac('sha256', this.oauthStateSecret)
      .update(payload)
      .digest('hex')
      .substring(0, 32);
  }

  private safeCompare(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    try {
      return timingSafeEqual(Buffer.from(a), Buffer.from(b));
    } catch {
      return false;
    }
  }

  private async loadOAuthConfig(): Promise<{ clientKey: string; clientSecret: string; redirectUri: string }> {
    try {
      const settings = await this.settingsService.getAll();
      const dbClientKey = settings['DOUYIN_CLIENT_KEY'] || '';
      const dbClientSecret = settings['DOUYIN_CLIENT_SECRET'] || '';
      const dbRedirectUri = settings['DOUYIN_REDIRECT_URI'] || '';

      if (dbClientKey && dbClientSecret) {
        this.logger.log('从系统设置数据库中加载OAuth凭证');
        return {
          clientKey: dbClientKey,
          clientSecret: dbClientSecret,
          redirectUri: dbRedirectUri || this.redirectUri,
        };
      }
    } catch (error) {
      this.logger.warn(`从数据库加载OAuth凭证失败，使用环境变量: ${(error as Error).message}`);
    }

    return {
      clientKey: this.clientKey,
      clientSecret: this.clientSecret,
      redirectUri: this.redirectUri,
    };
  }

  async validateConfig(): Promise<{ valid: boolean; message: string }> {
    const config = await this.loadOAuthConfig();
    if (!config.clientKey || !config.clientSecret) {
      return {
        valid: false,
        message: '抖音OAuth未配置。请在系统设置>平台集成中填写抖音应用凭证（Client Key和Client Secret），或在.env文件中配置DOUYIN_CLIENT_KEY和DOUYIN_CLIENT_SECRET。获取方式：登录 developer.open-douyin.com 创建应用',
      };
    }
    return { valid: true, message: '' };
  }

  async generateAuthUrl(userId: string): Promise<string> {
    const config = await this.loadOAuthConfig();
    if (!config.clientKey || !config.clientSecret) {
      throw new BadRequestException('抖音OAuth未配置。请在系统设置>平台集成中填写抖音应用凭证，或在.env文件中配置。');
    }

    // 生成带签名和时效的安全 state，防止 CSRF 攻击
    const state = this.generateSecureState(userId);

    return this.buildAuthUrl(state, config);
  }

  /**
   * 拼接抖音 OAuth 授权 URL（不生成 state）
   *
   * 设计意图：
   *   - P0-08 统一 OAuth state：platform-adapter 模块的 DouyinAdapter 使用 OauthStateUtil
   *     生成统一格式的 state（base64url(payload).base64url(hmac) + nonce 一次性），
   *     通过本方法拼接 URL，避免重复实现 URL 构造逻辑。
   *   - matrix 模块内部仍可继续使用 generateAuthUrl（内部生成 douyin 旧格式 state）。
   *
   * 信息来源：抖音开放平台 OAuth 文档（截至 2026-07-18）
   *   https://open.douyin.com/platform/oauth/connect/
   */
  async buildAuthUrl(
    state: string,
    config?: { clientKey: string; clientSecret: string; redirectUri: string },
  ): Promise<string> {
    const oauthConfig = config ?? (await this.loadOAuthConfig());
    if (!oauthConfig.clientKey || !oauthConfig.clientSecret) {
      throw new BadRequestException('抖音OAuth未配置。请在系统设置>平台集成中填写抖音应用凭证，或在.env文件中配置。');
    }
    const params = new URLSearchParams({
      client_key: oauthConfig.clientKey,
      response_type: 'code',
      scope: 'user_info,video.create,video.data,video.list',
      redirect_uri: oauthConfig.redirectUri,
      state,
    });
    const authUrl = `https://open.douyin.com/platform/oauth/connect/?${params.toString()}`;
    this.logger.log(`生成抖音OAuth授权URL，redirect_uri=${oauthConfig.redirectUri}`);
    return authUrl;
  }

  async handleCallback(code: string): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    openId: string;
  }> {
    if (!code) {
      throw new BadRequestException('缺少授权码(code)参数');
    }

    const config = await this.loadOAuthConfig();
    if (!config.clientKey || !config.clientSecret) {
      throw new BadRequestException('抖音OAuth未配置。请在系统设置>平台集成中填写抖音应用凭证。');
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          'https://open.douyin.com/oauth/access_token/',
          {
            client_key: config.clientKey,
            client_secret: config.clientSecret,
            code,
            grant_type: 'authorization_code',
          },
        ),
      );

      const body = response.data;
      this.logger.log(`抖音Token响应: ${JSON.stringify(body)}`);

      if (body?.data?.error_code || body?.data?.error) {
        const errMsg = body.data.description || body.data.error || 'token换取失败';
        this.logger.error(`抖音OAuth token错误: ${errMsg}`);
        throw new BadRequestException(`抖音授权失败: ${errMsg}`);
      }

      const data = body?.data;
      if (!data?.access_token) {
        this.logger.error(`抖音OAuth返回数据不完整: ${JSON.stringify(body)}`);
        throw new BadRequestException('抖音授权返回数据不完整，请检查应用配置');
      }

      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresIn: data.expires_in || 86400,
        openId: data.open_id,
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error(`抖音OAuth回调处理失败: ${(error as Error).message}`);
      throw new BadRequestException(
        `抖音OAuth回调处理失败: ${(error as Error).message}`,
      );
    }
  }

  async refreshToken(refreshToken: string): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  }> {
    if (!refreshToken) {
      throw new BadRequestException('缺少refresh_token参数');
    }

    const config = await this.loadOAuthConfig();
    if (!config.clientKey || !config.clientSecret) {
      throw new BadRequestException('抖音OAuth未配置。请在系统设置>平台集成中填写抖音应用凭证。');
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          'https://open.douyin.com/oauth/refresh_token/',
          {
            client_key: config.clientKey,
            client_secret: config.clientSecret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token',
          },
        ),
      );

      const body = response.data;

      if (body?.data?.error_code || body?.data?.error) {
        const errMsg = body.data.description || body.data.error || 'token刷新失败';
        this.logger.error(`抖音刷新token错误: ${errMsg}`);
        throw new BadRequestException(`抖音刷新令牌失败: ${errMsg}`);
      }

      const data = body?.data;
      if (!data?.access_token) {
        throw new BadRequestException('抖音刷新令牌返回数据不完整');
      }

      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || refreshToken,
        expiresIn: data.expires_in || 86400,
      };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error(`抖音刷新令牌失败: ${(error as Error).message}`);
      throw new BadRequestException(
        `抖音刷新令牌失败: ${(error as Error).message}`,
      );
    }
  }
}
