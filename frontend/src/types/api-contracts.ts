/**
 * 前后端 API 契约类型定义（P1-03.1）
 *
 * 本文件是前后端 API 契约的唯一权威来源，所有字段名、类型、可选性
 * 与后端 DTO / 控制器返回值完全一致。
 *
 * 维护策略：
 *   - 任何后端 DTO 变更必须同步更新本文件
 *   - backend/scripts/contract-scan.ts 会自动扫描漂移
 *   - backend/src/contract.spec.ts 守护关键契约不变量
 *
 * 命名规范：
 *   - 类型名：PascalCase
 *   - 字段名：camelCase（与后端 DTO 一致）
 *   - 可选字段：标注 `?`（与后端 @IsOptional 一致）
 *
 * 来源：spec.md P1-03 "Requirement: 契约一致性守护"
 * 信息时效：截至 2026-07-30
 */

// ============================================================
// 通用响应包装
// ============================================================

/**
 * 后端 HttpExceptionFilter 统一返回格式。
 * 与 backend/src/common/filters/http-exception.filter.ts 对齐。
 */
export interface ApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T;
}

/**
 * 分页响应格式。
 * 与后端 PaginationHelper 返回结构对齐。
 */
export interface PaginatedResponse<T = unknown> {
  code: number;
  message: string;
  data: {
    items: T[];
    total: number;
    page: number;
    pageSize: number;
  };
}

/**
 * 错误响应（与后端 HttpExceptionFilter 一致，无 errors 字段）。
 */
export interface ErrorResponse {
  code: number;
  message: string;
}

// ============================================================
// 认证模块（/auth）
// 后端来源：backend/src/modules/auth/auth.controller.ts
// ============================================================

/**
 * 登录请求 DTO。
 * 后端来源：backend/src/modules/auth/dto/login.dto.ts
 */
export interface LoginRequest {
  username: string;
  password: string;
}

/**
 * 登录响应 — P1-08 [BREAKING]: 仅含用户信息,不含 token 字符串。
 *
 * 设计说明（P1-08 已实现）：
 *   - 认证令牌通过 httpOnly + Secure + SameSite=Lax cookie 颁发（Set-Cookie 头）
 *   - access_token cookie：Max-Age=2h，Path=/
 *   - refresh_token cookie：Max-Age=7d，Path=/auth
 *   - 前端不持有 token 字符串（useAuthStore 仅存用户信息）
 *   - 响应体仅含 user 字段,token 字符串不再通过响应体暴露(防 XSS)
 *
 * 后端来源：backend/src/modules/auth/auth.controller.ts -> login()
 */
export interface LoginResponse {
  /** 已认证用户信息（剥离 passwordHash） */
  user: AuthUserResponse;
}

/**
 * 令牌对（access + refresh）。
 * 后端来源：backend/src/modules/auth/auth.service.ts -> TokenPair
 */
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

/**
 * 刷新令牌请求 DTO — P1-08: 已废弃,refresh 端点仅从 cookie 读取 refresh_token。
 *
 * 后端来源：backend/src/modules/auth/dto/refresh-token.dto.ts
 *
 * P1-08 变更:
 *   - refresh_token 通过 httpOnly cookie 自动携带,前端无需传递
 *   - 后端 refresh 端点签名已移除 @Body() 参数
 *   - 此类型保留仅为向后兼容,前端不应再使用
 *
 * @deprecated P1-08 起不再使用,refresh 由浏览器自动携带 cookie 触发
 */
export interface RefreshRequest {
  refreshToken?: string;
}

/**
 * 刷新令牌响应（与 TokenPair 一致）。
 * 后端来源：backend/src/modules/auth/auth.service.ts -> refresh()
 */
export type RefreshResponse = TokenPair;

/**
 * 登出响应。
 * 后端来源：backend/src/modules/auth/auth.controller.ts -> logout()
 * 行为：清除 access_token / refresh_token cookie，撤销 refresh token（加入黑名单）
 */
export interface LogoutResponse {
  message: string;
}

/**
 * 已认证用户视图（剥离 passwordHash）。
 * 后端来源：backend/src/modules/auth/auth.service.ts -> toAuthUser() / AuthUserResponse
 *
 * P0-05 变更：
 *   - roleCodes: string[] 为权限判断主字段（与 JWT role_codes 一致）
 *   - roles: string[] 为向后兼容保留（role.name 数组），P1-08 将移除
 */
export interface AuthUserResponse {
  id: string;
  username: string;
  email: string;
  displayName?: string;
  avatar?: string;
  avatarUrl?: string;
  department?: string;
  /** 角色 code 数组（权限判断主字段，与 JWT role_codes 一致） */
  roleCodes: string[];
  /**
   * 角色 name 数组（向后兼容字段）。
   * @deprecated P0-05 起改用 roleCodes；P1-08 将移除。
   */
  roles: string[];
  isActive?: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * /auth/profile GET 响应（与 AuthUserResponse 一致）。
 */
export type MeResponse = AuthUserResponse;

/**
 * 更新个人资料请求 DTO。
 * 后端来源：backend/src/modules/auth/dto/update-profile.dto.ts
 */
export interface UpdateProfileRequest {
  displayName?: string;
  email?: string;
  avatarUrl?: string;
  department?: string;
}

// ============================================================
// 用户管理（/admin/users, /users）
// 后端来源：backend/src/modules/admin/admin-user.controller.ts
// ============================================================

/**
 * 内部创建用户请求 DTO（P0-04 替代公开注册）。
 * 后端来源：backend/src/modules/admin/dto/create-user.dto.ts
 *
 * 权限要求：sys:user:create
 * 强制规则：roleCodes 不可为空（拒绝"无角色用户"创建）
 */
export interface CreateUserRequest {
  username: string;
  email: string;
  /** 初始密码（最小长度 8） */
  password: string;
  /** 角色 code 列表（不可为空，至少一个） */
  roleCodes: string[];
  displayName?: string;
}

/**
 * 用户视图响应（与 AuthUserResponse 结构一致）。
 */
export type UserResponse = AuthUserResponse;

/**
 * 更新用户请求（沿用 UpdateProfileRequest 字段，可扩展角色分配）。
 */
export interface UpdateUserRequest extends UpdateProfileRequest {
  /** 角色 code 列表（更新角色时必填） */
  roleCodes?: string[];
  isActive?: boolean;
}

// ============================================================
// 角色管理（/auth/roles）
// 后端来源：backend/src/modules/auth/role.controller.ts
// ============================================================

/**
 * 角色视图响应。
 * 后端来源：backend/src/modules/auth/role.service.ts
 *
 * P0-05：code 字段为权限判断主字段（永不使用 name 比对权限）
 */
export interface RoleResponse {
  id: string;
  /** 角色名称（展示用） */
  name: string;
  /** 角色编码（唯一，权限判断主字段） */
  code: string;
  description?: string;
  permissions?: string[];
  createdAt: string;
  updatedAt: string;
}

/**
 * 创建角色请求 DTO。
 * 后端来源：backend/src/modules/auth/dto/role.dto.ts -> CreateRoleDto
 */
export interface CreateRoleRequest {
  name: string;
  code: string;
  description?: string;
  permissions?: string[];
}

/**
 * 更新角色请求 DTO（code 不可更新）。
 * 后端来源：backend/src/modules/auth/dto/role.dto.ts -> UpdateRoleDto
 */
export interface UpdateRoleRequest {
  name?: string;
  description?: string;
  permissions?: string[];
}

// ============================================================
// Chat Proxy（/chat-proxy）
// 后端来源：backend/src/modules/chat-proxy/chat-proxy.controller.ts
// ============================================================

/**
 * Chat Proxy 请求 DTO。
 * 后端来源：backend/src/modules/chat-proxy/dto/chat-proxy.dto.ts
 *
 * P0-06 安全收敛：
 *   - 无 max_tokens 字段（服务端配置上限，默认 4096，由 CHAT_PROXY_MAX_TOKENS 控制）
 *   - 客户端透传的 max_tokens 会被服务端忽略/裁剪
 *   - 权限要求：chat:proxy:use
 *   - 限流绑定已认证用户 ID
 */
export interface ChatProxyRequest {
  /** 对话消息列表 */
  messages: ChatProxyMessage[];
  /** 上下文信息（可选） */
  context?: ChatProxyContext;
}

/**
 * 对话消息。
 * 后端来源：backend/src/modules/chat-proxy/dto/chat-proxy.dto.ts -> ChatMessageDto
 *
 * 深度修复（2026-07-31 DR-03）：后端 role 已从 string 收紧为联合类型，
 * 前端同步收紧以保持契约一致。
 */
export type ChatProxyMessageRole = 'user' | 'assistant' | 'system';

export interface ChatProxyMessage {
  role: ChatProxyMessageRole;
  content: string;
}

/**
 * Chat Proxy 上下文。
 * 后端来源：backend/src/modules/chat-proxy/dto/chat-proxy.dto.ts -> ContextDto
 */
export interface ChatProxyContext {
  page?: {
    currentPage?: string;
    pageTitle?: string;
    urlParams?: string;
    pageIntent?: string;
    dataSummary?: string;
  };
  user?: {
    userRole?: string;
    userDisplayName?: string;
    userId?: string;
  };
  system?: {
    apiKeysStatus?: Record<string, { configured: boolean; provider: string }>;
    boundAccountCount?: number;
    contentCount?: number;
    hasActiveCollectionTasks?: boolean;
    hasScheduledPublishes?: boolean;
    systemConfigSummary?: string;
    leadCount?: number;
    customerServiceOpenCount?: number;
    followUpTodayCount?: number;
    assetCount?: number;
    topicCount?: number;
    aiTaskActiveCount?: number;
    teamMemberCount?: number;
    dashboardSummary?: string;
  };
  // 兼容旧版扁平字段
  currentPage?: string;
  pageTitle?: string;
  userRole?: string;
  urlParams?: string;
  userDisplayName?: string;
  apiKeysStatus?: Record<string, { configured: boolean; provider: string }>;
}

/**
 * Chat Proxy 响应为 SSE 流（text/event-stream）。
 *
 * 每个事件 data 字段为 JSON：
 *   - 正常：{ ...chunkData }
 *   - 错误：{ error: { message: string } }
 *   - 结束：[DONE]
 *
 * P0-06.3：响应体与日志均不含 DeepSeek Key 明文。
 */
export interface ChatProxySSEChunk {
  /** 流式内容片段（具体结构由服务端 LLM 返回决定） */
  [key: string]: unknown;
}

export interface ChatProxySSEError {
  error: {
    message: string;
  };
}

// ============================================================
// Analytics（/dashboard）
// 后端来源：backend/src/modules/analytics/analytics.controller.ts
// ============================================================

/**
 * 分析结果统一包装（P0-09: 禁止 mock 数据）。
 * 后端来源：backend/src/modules/analytics/analytics.service.ts -> AnalyticsResult<T>
 *
 * 设计意图：
 *   - 平台 API 失败或数据不可用时，data 为 null，error 说明原因，partial=true
 *   - 聚合时部分维度不可用时，data 可能仍有值，但 partial=true 且列出受影响维度
 *   - 前端依据 partial 与 affectedDimensions 展示"部分数据不可用"横幅
 */
export interface AnalyticsResult<T> {
  /** 实际数据；失败时为 null */
  data: T | null;
  /** 错误说明（partial=true 时有值） */
  error?: string;
  /** 是否为部分数据（任何子查询失败即为 true） */
  partial: boolean;
  /** 受影响的维度/平台列表（partial=true 时有值） */
  affectedDimensions?: string[];
}

/**
 * 数据概览（/dashboard/overview 响应 data 字段类型）。
 * 后端来源：backend/src/modules/analytics/analytics.service.ts -> OverviewData
 */
export interface AnalyticsOverviewData {
  totalContents: number;
  publishedContents: number;
  draftContents: number;
  totalAccounts: number;
  activeAccounts: number;
  totalPublishRecords: number;
  publishedRecords: number;
  failedRecords: number;
  avgEngagementRate: number;
}

/**
 * /dashboard/overview 响应（含 partial 标记）。
 */
export type AnalyticsOverviewResponse = AnalyticsResult<AnalyticsOverviewData>;

/**
 * 数据追踪汇总（/dashboard/tracking-overview 响应 data 字段类型）。
 * 后端来源：backend/src/modules/analytics/analytics.service.ts -> TrackingOverviewData
 */
export interface AnalyticsTrackingOverviewData {
  totalPlays: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  totalFollowers: number;
  totalRecords: number;
  byPlatform: Array<{
    platform: string;
    plays: number;
    engagement: number;
    records: number;
  }>;
}

/**
 * 触发数据同步请求 DTO。
 * 后端来源：backend/src/modules/analytics/analytics.dto.ts -> TriggerSyncDto
 */
export interface TriggerSyncRequest {
  platform?: string;
  triggerType?: 'scheduled' | 'triggered' | 'event';
}

/**
 * 创建预警规则请求 DTO。
 * 后端来源：backend/src/modules/analytics/analytics.dto.ts -> CreateAlertRuleDto
 */
export interface CreateAlertRuleRequest {
  name: string;
  metric: 'engagement_rate' | 'views' | 'likes' | 'comments' | 'shares' | 'conversion_rate' | 'roi' | 'follower_count';
  operator: 'gt' | 'lt' | 'gte' | 'lte' | 'drop' | 'spike';
  threshold: number;
  windowHours?: number;
  platform?: string;
  severity?: 'info' | 'warning' | 'critical';
  cooldownMinutes?: number;
}

/**
 * 更新预警规则请求 DTO。
 * 后端来源：backend/src/modules/analytics/analytics.dto.ts -> UpdateAlertRuleDto
 */
export interface UpdateAlertRuleRequest {
  name?: string;
  threshold?: number;
  isEnabled?: boolean;
  severity?: 'info' | 'warning' | 'critical';
  cooldownMinutes?: number;
}

// ============================================================
// AI Generation（/ai-generation）
// 后端来源：backend/src/modules/ai-studio/controllers/ai-generation.controller.ts
// ============================================================

/**
 * 异步生成请求 DTO。
 * 后端来源：backend/src/modules/ai-studio/dto/async-generate.dto.ts
 */
export interface AsyncGenerateRequest {
  /** 生成类型 */
  type: 'text' | 'image' | 'video' | 'mixcut';
  /** 提示词 */
  prompt: string;
  /** 参考素材 ID 列表 */
  referenceAssetIds?: string[];
  /** 模型标识 */
  model?: string;
  /** 额外参数 */
  extraParams?: Record<string, unknown>;
}

/**
 * 异步生成响应（返回 jobId）。
 */
export interface AsyncGenerateResponse {
  jobId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
}

// ============================================================
// API Keys（/api-keys）
// 后端来源：backend/src/modules/api-keys/api-keys.controller.ts
// ============================================================

/**
 * 创建 API Key 请求 DTO。
 * 后端来源：backend/src/modules/api-keys/dto/create-api-key.dto.ts
 */
export interface CreateApiKeyRequest {
  provider: string;
  name: string;
  /** API Key 明文（仅创建时传输，存储时加密） */
  key: string;
  description?: string;
}

/**
 * API Key 视图响应（不含明文 key）。
 */
export interface ApiKeyResponse {
  id: string;
  provider: string;
  name: string;
  description?: string;
  /** Key 掩码（仅显示前后几位） */
  maskedKey: string;
  isActive: boolean;
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// Content（/content）
// 后端来源：backend/src/modules/content/content.controller.ts
// ============================================================

/**
 * 创建内容请求 DTO。
 * 后端来源：backend/src/modules/content/dto/create-content.dto.ts
 */
export interface CreateContentRequest {
  title: string;
  body: string;
  contentType?: string;
  tags?: string[];
  platformAdaptations?: Array<{
    platform: string;
    title?: string;
    body?: string;
    tags?: string[];
  }>;
}

/**
 * 内容视图响应。
 * 后端来源：backend/src/modules/content/entities/content.entity.ts
 */
export interface ContentResponse {
  id: string;
  title: string;
  body: string;
  contentType: string;
  status: string;
  tags: string[];
  authorId: string;
  authorName?: string;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * 更新内容请求 DTO。
 * 后端来源：backend/src/modules/content/dto/update-content.dto.ts
 */
export interface UpdateContentRequest {
  title?: string;
  body?: string;
  contentType?: string;
  status?: string;
  tags?: string[];
}

// ============================================================
// SCRM（/scrm）
// 后端来源：backend/src/modules/scrm/scrm.controller.ts
// ============================================================

/**
 * 外部联系人视图响应。
 * 后端来源：backend/src/modules/scrm/entities/external-contact.entity.ts
 */
export interface ScrmContactResponse {
  id: string;
  externalUserId: string;
  name: string;
  avatar?: string;
  type: number;
  corpId?: string;
  userId?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// Smart Assets（/smart-assets）
// 后端来源：backend/src/modules/smart-asset-library/smart-asset.controller.ts
// ============================================================

/**
 * 智能素材视图响应。
 * 后端来源：backend/src/modules/smart-asset-library/entities/
 */
export interface SmartAssetResponse {
  id: string;
  type: string;
  title: string;
  url: string;
  thumbnailUrl?: string;
  tags: string[];
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// Matrix（/matrix）
// 后端来源：backend/src/modules/matrix/matrix.controller.ts
// ============================================================

/**
 * 矩阵账号视图响应。
 * 后端来源：backend/src/modules/matrix/entities/platform-account.entity.ts
 */
export interface MatrixAccountResponse {
  id: string;
  platform: string;
  accountName: string;
  accountId: string;
  accountStatus: string;
  groupId?: string;
  groupName?: string;
  followerCount?: number;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// Review（/review）
// 后端来源：backend/src/modules/review/review.controller.ts
// ============================================================

/**
 * 审核任务视图响应。
 * 后端来源：backend/src/modules/review/review-task.entity.ts
 */
export interface ReviewTaskResponse {
  id: string;
  contentId: string;
  reviewerId: string;
  reviewerName?: string;
  status: string;
  comment?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// Model Config（/model-config）
// 后端来源：backend/src/modules/model-config/model-config.controller.ts
// ============================================================

/**
 * 模型提供商视图响应。
 * 后端来源：backend/src/modules/model-config/entities/model-provider.entity.ts
 */
export interface ModelProviderResponse {
  id: string;
  name: string;
  code: string;
  type: string;
  isActive: boolean;
  baseUrl?: string;
  supportedModels: string[];
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// 契约元数据（供 contract-scan.ts 与 contract.spec.ts 使用）
// ============================================================

/**
 * 关键契约不变量清单（contract.spec.ts 守护这些不变量）。
 *
 * 每条记录一个关键契约规则，测试通过类型断言验证。
 * 新增关键契约时在此追加，并同步在 contract.spec.ts 添加测试用例。
 */
export const CONTRACT_INVARIANTS = [
  'LoginResponse.user.roleCodes is string[] (P0-05)',
  'CreateUserRequest.roleCodes is required non-empty array (P0-04)',
  'ChatProxyRequest has no max_tokens field (P0-06)',
  'AnalyticsResult.partial is boolean (P0-09)',
  'AnalyticsResult.error is optional string (P0-09)',
  'AuthUserResponse.roleCodes is string[] (P0-05)',
  'RoleResponse.code is string (P0-05)',
  'ChatProxyRequest.messages is non-empty array (P0-06)',
  'AnalyticsOverviewResponse wraps data in AnalyticsResult (P0-09)',
  'LoginResponse has no tokens field (P1-08: tokens via httpOnly cookie only)',
] as const;

/**
 * 契约版本（变更时递增，便于排查前后端版本不匹配）。
 */
export const API_CONTRACT_VERSION = '1.0.0';
