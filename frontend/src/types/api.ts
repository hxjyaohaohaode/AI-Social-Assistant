export interface ApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T;
}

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
 * P2 死代码清理：移除 errors? 字段。
 * 后端 HttpExceptionFilter 统一返回 { code, message, data } 格式，不会返回 { errors } 结构。
 */
export interface ErrorResponse {
  code: number;
  message: string;
}

export interface UserInfo {
  id: string;
  username: string;
  email: string;
  displayName?: string;
  avatar?: string;
  avatarUrl?: string;
  department?: string;
  /**
   * 角色 code 数组（P0-05 起为权限判断的主字段，与后端 JWT role_codes 一致）。
   * 由后端 AuthUserResponse.roleCodes 返回，值为 RoleEntity.code（如 'super_admin'）。
   */
  roleCodes?: string[];
  /**
   * @deprecated P0-05 起改用 roleCodes；P1-08 将移除。
   * 旧字段保留以兼容后端 AuthUserResponse.roles（角色 name 数组）。
   */
  roles: UserRole[];
  isActive?: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * P2 类型一致性修复：添加 'admin' 角色以匹配后端 seed 数据。
 * 后端 main.ts seed 创建的角色名为 'admin'，前端原类型缺少此值会导致 access.ts 权限判断失效。
 */
export type UserRole = 'super_admin' | 'admin' | 'operator' | 'editor' | 'analyst' | 'viewer';

export interface LoginRequest {
  username: string;
  password: string;
}

/**
 * P1-08 [BREAKING]: 登录响应仅含用户信息,不含 token 字符串。
 *
 * 设计意图:
 *   - 认证令牌通过 httpOnly + Secure + SameSite=Lax cookie 颁发(Set-Cookie 头)
 *   - 前端无法读取 httpOnly cookie(XSS 防护),因此响应体不暴露 token
 *   - 前端通过 /auth/profile 端点验证 cookie 有效性并获取用户信息
 *
 * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
 */
export interface LoginResponse {
  /** 已认证用户信息(剥离 passwordHash) */
  user: UserInfo;
}

export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}

/**
 * P1-08: refresh 请求不再需要传递 refreshToken 参数(通过 httpOnly cookie 自动携带)。
 * @deprecated P1-08 起此类型不再使用,保留仅为向后兼容。
 */
export interface RefreshTokenRequest {
  refreshToken?: string;
}

/**
 * H-01: refresh 响应体仅含用户信息,token 完全通过 httpOnly Set-Cookie 下发。
 * 后端 auth.controller.refresh 自 2026-08-14 起返回 { user },不再返回 access/refresh token 字符串,
 * 本类型与后端响应契约保持一致(规则:数据库模型 ↔ API接口 ↔ 前端类型定义 三方一致)。
 */
export interface RefreshTokenResponse {
  user: UserInfo;
}
