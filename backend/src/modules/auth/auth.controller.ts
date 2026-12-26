import { Controller, Post, Get, Put, Body, UseGuards, HttpCode, HttpStatus, Res, Req, UnauthorizedException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import { Response, Request } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
// 漏洞1修复：导入权限装饰器，为 profile 接口添加细粒度权限校验
// 设计意图：与全局 PermissionGuard 配合，确保只有持有对应数据范围权限的用户可访问个人资料接口
import { RequirePermissions } from './decorators/permissions.decorator';

/**
 * P1-08 [BREAKING]: refresh_token cookie 的 Path 限定为 '/api/auth'。
 *
 * 设计意图:
 *   - access_token cookie: Path=/,所有 API 请求均携带
 *   - refresh_token cookie: Path=/api/auth,仅在 /api/auth 下发送
 *   - 限制 Path 可减少 refresh_token 在其他请求中的暴露面(即使是 httpOnly)
 *
 * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
 *       OWASP Cookie Security Cheat Sheet — "Path" 章节
 */
const REFRESH_TOKEN_COOKIE_PATH = '/api/auth';

/**
 * P1-08: 从请求 cookie 中提取 refresh_token。
 *
 * 设计意图:
 *   - refresh_token 仅通过 httpOnly cookie 传递,前端无法读取(XSS 防护)
 *   - 此函数手动解析 cookie 头(兼容 Express 4.x 未使用 cookie-parser 中间件的场景)
 *   - 使用 decodeURIComponent 处理 cookie 值中的特殊字符
 */
function extractRefreshTokenFromCookie(req: Request): string | null {
  if (req.headers.cookie) {
    const cookies = req.headers.cookie.split(';');
    for (const cookie of cookies) {
      const [name, value] = cookie.trim().split('=');
      if (name === 'refresh_token') {
        return decodeURIComponent(value);
      }
    }
  }
  return null;
}

@ApiTags('认证')
// P0-04.5: 类级权限元数据 — @Public 方法(login/refresh/logout)由 PermissionGuard 的 isPublicRoute 放行
// 非 @Public 方法(profile)继承类级 'data:own_accounts' 权限，所有持有合法角色的用户均可访问
@RequirePermissions('data:own_accounts')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) { }

  /**
   * Cookie secure 标志：生产环境强制 HTTPS，开发环境允许 HTTP
   * 设计意图：防止生产环境 Cookie 通过未加密连接被中间人窃取
   */
  private get cookieSecure(): boolean {
    return this.configService.get<string>('NODE_ENV') === 'production';
  }

  /**
   * 登录端点 — P1-08: 通过 Set-Cookie 颁发 httpOnly access/refresh token。
   *
   * 安全策略:
   *   1. access_token cookie: httpOnly + Secure + SameSite=Lax + Path=/ + Max-Age=与 JWT exp 同源(默认 15m)
   *   2. refresh_token cookie: httpOnly + Secure + SameSite=Lax + Path=/api/auth + Max-Age=7d(与 JWT_REFRESH_EXPIRATION 同源)
   *   3. 响应体仅含用户基本信息(user),不含 token 字符串(前端无法读取 httpOnly cookie)
   *   4. 开发环境(HTTP)Secure=false,生产环境(HTTPS)Secure=true
   *
   * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
   */
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ mutate: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: '用户登录' })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.login(dto);
    res.cookie('access_token', result.tokens.accessToken, {
      httpOnly: true,
      secure: this.cookieSecure,
      sameSite: 'lax',
      // H-01: 与 access JWT exp 同源派生(默认 15m),不再硬编码 2h
      maxAge: this.authService.getAccessTokenExpirationMs(),
      path: '/',
    });
    res.cookie('refresh_token', result.tokens.refreshToken, {
      httpOnly: true,
      secure: this.cookieSecure,
      sameSite: 'lax',
      // H-01: 与 refresh JWT exp 同源派生(默认 7d)
      maxAge: this.authService.getRefreshTokenExpirationMs(),
      // P1-08: refresh_token 限定 Path=/api/auth,减少其他请求中的暴露面
      path: REFRESH_TOKEN_COOKIE_PATH,
    });
    // P1-08: 响应体仅含用户信息,不含 token 字符串(防止 XSS 窃取)
    return { user: result.user };
  }

  /**
   * 刷新令牌端点 — P1-08 [BREAKING]: 仅从 cookie 读取 refresh_token,不再接受 body。
   *
   * 安全策略:
   *   1. refresh_token 仅通过 httpOnly cookie 传递(前端无法读取,防 XSS)
   *   2. cookie 缺失或无效 → 401 Unauthorized
   *   3. 刷新成功后重新 Set-Cookie(access + refresh),实现 token 轮换
   *   4. 旧 refresh token 的 jti 加入 Redis 黑名单(P1-07,在 authService.refresh 内部处理)
   *
   * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
   *       Scenario: refresh 端点校验 cookie 中的 refresh_token 而非 body
   */
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  // 2026-08-23 P2：refresh 端点单独限流 10 次/分钟（匿名可达，防 token 喷射/暴力刷新）
  @Throttle({ mutate: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: '刷新令牌' })
  async refresh(
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    // P1-08: 仅从 cookie 读取 refresh_token,不再接受 body 中的 refreshToken 字段
    const token = extractRefreshTokenFromCookie(req);
    if (!token) {
      throw new UnauthorizedException('刷新令牌不存在');
    }
    const result = await this.authService.refresh(token);
    res.cookie('access_token', result.tokens.accessToken, {
      httpOnly: true,
      secure: this.cookieSecure,
      sameSite: 'lax',
      // H-01: 与 access JWT exp 同源派生(默认 15m),不再硬编码 2h
      maxAge: this.authService.getAccessTokenExpirationMs(),
      path: '/',
    });
    res.cookie('refresh_token', result.tokens.refreshToken, {
      httpOnly: true,
      secure: this.cookieSecure,
      sameSite: 'lax',
      // H-01: 与 refresh JWT exp 同源派生(默认 7d)
      maxAge: this.authService.getRefreshTokenExpirationMs(),
      // P1-08: refresh_token 限定 Path=/api/auth
      path: REFRESH_TOKEN_COOKIE_PATH,
    });
    // H-01 [BREAKING]: 响应体不再返回 access/refresh token 字符串。
    // token 仅通过上方 Set-Cookie(httpOnly)下发;响应体只含用户信息,
    // 消除 token 经响应体泄露到 JS 可读域的通道(审计 H-01 / Task 1.6.3)。
    return { user: result.user };
  }

  /**
   * 登出端点 — P1-08: 清除两个 httpOnly cookie + 撤销 refresh token。
   *
   * 安全策略:
   *   1. 从 cookie 提取 refresh_token,调用 revokeRefreshToken 加入 Redis 黑名单
   *   2. Set-Cookie 清除 access_token(Path=/)与 refresh_token(Path=/api/auth)
   *   3. clearCookie 的 path 必须与设置时一致,否则浏览器不会清除
   *   4. 即使 revoke 失败也必须清除 cookie(登出主要靠清 cookie)
   *
   * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
   */
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '退出登录' })
  async logout(
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    // 漏洞2修复：登出时撤销 refresh token，防止 token 被盗后继续使用
    // 设计意图：从 Cookie 提取 refresh token 加入黑名单，即使 token 未过期也无法再用于刷新
    const refreshToken = extractRefreshTokenFromCookie(req);
    if (refreshToken) {
      await this.authService.revokeRefreshToken(refreshToken);
    }
    // P1-08: 清除 cookie,path 必须与设置时一致(access=/, refresh=/api/auth)
    res.clearCookie('access_token', { path: '/', secure: this.cookieSecure, sameSite: 'lax' });
    res.clearCookie('refresh_token', { path: REFRESH_TOKEN_COOKIE_PATH, secure: this.cookieSecure, sameSite: 'lax' });
    return { message: '已退出登录' };
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  // 漏洞1修复：profile 接口添加权限校验
  // 设计意图：data:own_accounts 是所有角色（admin/operator/creator/viewer）均持有的数据范围权限，
  //   super_admin 通过 '*' 通配符短路通过。此处装饰器主要起"已认证 + 持有合法角色"的双重校验作用，
  //   防止 JWT 被篡改后无角色用户访问 profile 接口
  @RequirePermissions('data:own_accounts')
  @ApiOperation({ summary: '获取当前用户信息(P1-08: 也可作为 /auth/me 端点,基于 cookie 鉴权)' })
  async getProfile(@CurrentUser() user: { id: string }) {
    // P2 类型一致性修复：返回 AuthUserResponse 格式，roles 为 string[] 而非 RoleEntity[]
    // 同时剥离 passwordHash，防止敏感字段泄露
    // P1-08: 此端点供前端 getInitialState 调用,验证 cookie 有效性并获取用户信息
    return this.authService.getAuthUserById(user.id);
  }

  @Put('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  // 漏洞1修复：profile 更新接口同样添加权限校验
  @RequirePermissions('data:own_accounts')
  @ApiOperation({ summary: '更新当前用户个人信息' })
  async updateProfile(
    @CurrentUser() user: { id: string },
    @Body() dto: UpdateProfileDto,
  ) {
    return this.authService.updateProfile(user.id, dto);
  }
}
