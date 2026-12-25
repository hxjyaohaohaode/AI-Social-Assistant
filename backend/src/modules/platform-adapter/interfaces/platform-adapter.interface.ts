/**
 * 平台适配器统一接口
 * 所有平台（抖音/小红书/视频号）的 OAuth 授权、内容发布与数据回流都通过此接口
 *
 * 信息时效：截至 2026-07-18
 * 信息来源：
 *  - 抖音开放平台官方文档 https://developer.open-douyin.com/
 *  - 小红书开放平台官方文档 https://xiaohongshu.apifox.cn/doc-2810928
 */

/** OAuth 授权结果（持久化到 platform_account 表） */
export interface OAuthTokenResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  openId: string;
  /** 平台返回的原始用户信息（昵称/头像等，可选） */
  userInfo?: {
    nickname?: string;
    avatar?: string;
    unionId?: string;
  };
}

/** OAuth 回调解析结果 */
export interface OAuthCallbackResult extends OAuthTokenResult {
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
}

/** 发布请求参数 */
export interface PublishContentInput {
  title: string;
  body?: string;
  hashtags?: string[];
  videoUrl?: string;
  coverUrl?: string;
  images?: string[];
  /** 平台透传字段 */
  metadata?: Record<string, unknown>;
}

/** 发布账号上下文（已解密凭证） */
export interface PublishAccountContext {
  id: string;
  platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';
  accessToken: string;
  refreshToken?: string;
  openId?: string;
  cookieData?: string;
}

/** 发布结果 */
export interface PublishResult {
  platform: string;
  postId: string;
  postUrl?: string;
  status: 'published' | 'under_review' | 'failed' | 'queued_for_rpa';
  message?: string;
  /** 平台原始响应，用于审计 */
  raw?: Record<string, unknown>;
}

/** 平台数据回流（视频/笔记） */
export interface PlatformContentAnalytics {
  postId: string;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  shareCount?: number;
  collectCount?: number;
  exposureCount?: number;
  readCount?: number;
  fetchedAt: string;
}

/** 平台账号数据 */
export interface PlatformAccountAnalytics {
  followerCount?: number;
  followingCount?: number;
  totalPostCount?: number;
  totalLikeCount?: number;
  fetchedAt: string;
}

export interface PlatformAdapter {
  readonly platform: 'douyin' | 'xiaohongshu' | 'wechat_channel';

  // ============ OAuth 授权能力 ============
  /** 生成 OAuth 授权 URL（含 CSRF state） */
  generateAuthUrl(userId: string): Promise<string>;
  /** 处理 OAuth 回调：code 换 access_token */
  handleCallback(code: string, state: string): Promise<OAuthCallbackResult>;
  /** 刷新 access_token */
  refreshAccessToken(refreshToken: string): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  }>;

  // ============ 发布能力 ============
  publish(content: PublishContentInput, account: PublishAccountContext): Promise<PublishResult>;
  validateContent(content: PublishContentInput): Promise<{ valid: boolean; errors: string[] }>;
  getPreview(content: PublishContentInput, account: PublishAccountContext): Promise<Record<string, unknown>>;
  /** 查询异步发布任务状态（部分平台如抖音/小红书审核后才出结果） */
  getPublishStatus?(postId: string, account: PublishAccountContext): Promise<{
    status: 'published' | 'under_review' | 'failed' | 'auditing';
    message?: string;
  }>;

  // ============ 数据采集能力 ============
  /** 视频/笔记维度数据回流 */
  getContentAnalytics?(postId: string, account: PublishAccountContext): Promise<PlatformContentAnalytics>;
  /** 账号维度数据 */
  getAccountAnalytics?(account: PublishAccountContext): Promise<PlatformAccountAnalytics>;

  // ============ 旧版兼容方法（保留以避免破坏 analytics 模块调用方） ============
  /** 旧版账号数据采集：直接传入 accountId + accessToken。
   *  新代码应使用 getAccountAnalytics；此方法仅为向后兼容保留 */
  getAccountData?(accountId: string, accessToken: string): Promise<Record<string, unknown>>;
  /** 旧版视频搜索接口（保留可选） */
  searchVideos?(params: { keyword: string; count?: number; accessToken: string }): Promise<{ list: Record<string, unknown>[]; hasMore: boolean }>;
  /** 旧版评论获取接口 */
  getComments?(contentId: string, params: { page?: number; count?: number; accessToken: string }): Promise<{ list: Record<string, unknown>[]; total: number }>;
  /** 旧版评论回复接口 */
  replyComment?(commentId: string, content: string, accessToken: string): Promise<{ success: boolean }>;

  // ============ 能力检测 ============
  getCapabilities(): PlatformCapabilities;
}

export interface PlatformCapabilities {
  canPublish: boolean;
  canPublishViaApi: boolean;
  canCollectData: boolean;
  canCollectCompetitorData: boolean;
  canManageComments: boolean;
  canAutoReply: boolean;
  maxTitleLength: number;
  maxBodyLength: number;
  supportedFormats: string[];
  requiresOAuth: boolean;
  requiresEnterpriseVerification: boolean;
}
