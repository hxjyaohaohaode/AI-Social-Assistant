export type Platform = 'douyin' | 'xiaohongshu' | 'wechat_channel';

export type AccountStatus = 'active' | 'expired' | 'disabled' | 'banned' | 'warning';

/**
 * Task 18.1：账号绑定方式枚举。
 * - cookie：人工粘贴 Cookie 字符串（适用于未开放 OAuth 的平台）
 * - oauth：标准 OAuth 2.0 授权（抖音官方授权流）
 * - manual：仅录入账号基础信息，未绑定可调用凭证
 */
export type AccountBindingType = 'cookie' | 'oauth' | 'manual';

export interface PlatformAccount {
  id: string;
  platform: Platform;
  platformUserId?: string;
  platformUsername?: string;
  displayName?: string;
  avatarUrl?: string;
  followerCount?: number;
  accountStatus: AccountStatus;
  healthScore: number;
  groupId?: string;
  /** Task 18.1：账号绑定方式，由后端根据凭证类型自动推断 */
  bindingType?: AccountBindingType;
  /**
   * P1 安全修复：后端不再返回加密的 accessToken/refreshToken/cookieData 本体，
   * 改为返回布尔标志位，前端仅能判断"是否已绑定"而拿不到凭证原文。
   */
  hasAccessToken?: boolean;
  hasRefreshToken?: boolean;
  hasCookieData?: boolean;
  tokenExpiresAt?: string;
  proxyConfig?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  lastSyncAt?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * 创建/更新账号时的请求载荷类型。
 *
 * P1 安全修复：与读取时的 PlatformAccount 分离。
 * - 写入时：用户可上传原始凭证（accessToken/refreshToken/cookieData），后端会加密存储
 * - 读取时：后端只返回 hasAccessToken/hasRefreshToken/hasCookieData 布尔标志位
 */
export interface CreateAccountPayload {
  platform: Platform;
  platformUserId?: string;
  platformUsername?: string;
  displayName?: string;
  avatarUrl?: string;
  followerCount?: number;
  accountStatus?: AccountStatus;
  healthScore?: number;
  groupId?: string;
  accessToken?: string;
  refreshToken?: string;
  cookieData?: string;
  tokenExpiresAt?: string;
  proxyConfig?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface AccountGroup {
  id: string;
  name: string;
  description?: string;
  /**
   * 修复2：后端 findAllGroups 通过聚合查询返回组内账号数，
   * 替代原 accountIds（后端从未真正返回过该字段，导致前端永远显示 0）。
   */
  accountCount?: number;
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AccountOperationLog {
  id: string;
  accountId: string;
  accountNickname: string;
  platform: Platform;
  operationType: 'login' | 'publish' | 'sync' | 'oauth_refresh' | 'health_check';
  status: 'success' | 'failed';
  detail: string;
  operatorId: string;
  createdAt: string;
}

export interface AccountListParams {
  page?: number;
  pageSize?: number;
  platform?: Platform;
  status?: AccountStatus;
  groupId?: string;
  keyword?: string;
}

export interface OAuthAuthorizeParams {
  platform: Platform;
}

export interface OAuthAuthorizeResult {
  authUrl?: string;
  state?: string;
  bindMode: 'oauth' | 'cookie';
  message?: string;
  platform: Platform;
}

/**
 * Task 18.1：绑定方式请求载荷。
 * - bindCookie：粘贴 cookie 字符串
 * - bindOAuth：使用 OAuth 授权码换 token（state 由前端跳转携带）
 */
export interface BindCookiePayload {
  cookieData: string;
  tokenExpiresAt?: string;
}

export interface BindOAuthPayload {
  code: string;
  state?: string;
}

export interface BindResult {
  accountId: string;
  bindingType: AccountBindingType;
  message: string;
}

/**
 * Task 18.2：账号健康监控结果。
 * 与后端 AccountHealthService.checkAccountHealth 返回结构对齐。
 */
export interface AccountAlert {
  level: 'info' | 'warning' | 'critical';
  code: string;
  message: string;
}

export type AccountHealthLevel = 'healthy' | 'warning' | 'critical' | 'unknown';

export interface AccountHealthResult {
  accountId: string;
  level: AccountHealthLevel;
  healthScore: number;
  isTokenExpired: boolean;
  isCookieValid: boolean;
  staleDays: number;
  alerts: AccountAlert[];
  checkedAt: string;
}

export interface AccountHealthSummaryItem {
  accountId: string;
  platform: Platform;
  displayName?: string;
  platformUsername?: string;
  level: AccountHealthLevel;
  healthScore: number;
  alertCount: number;
  lastSyncAt?: string;
}

export interface AccountHealthSummary {
  total: number;
  healthy: number;
  warning: number;
  critical: number;
  unknown: number;
  items: AccountHealthSummaryItem[];
}

/**
 * Task 18.3：AI 智能账号推荐请求与响应。
 * 调用 POST /matrix/accounts/recommend，由后端 LLMRouterService 评分排序。
 */
export interface ContentProfile {
  contentType: 'article' | 'image' | 'video' | 'mixed';
  title?: string;
  summary?: string;
  tags?: string[];
  platform?: Platform;
}

export interface TargetAudience {
  ageRange?: string;
  gender?: 'male' | 'female' | 'all';
  interests?: string[];
  region?: string;
}

export interface AccountRecommendation {
  accountId: string;
  platform: Platform;
  displayName?: string;
  platformUsername?: string;
  score: number;
  reasons: string[];
  followerCount?: number;
  healthScore?: number;
}

export interface AccountRecommendationResult {
  recommendations: AccountRecommendation[];
  contentProfile: ContentProfile;
  generatedAt: string;
}
