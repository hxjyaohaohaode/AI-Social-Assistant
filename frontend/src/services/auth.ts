import { post, get, put } from './api';
import type { LoginRequest, LoginResponse, UserInfo, RefreshTokenResponse } from '@/types/api';

export function login(data: LoginRequest) {
  return post<LoginResponse>('/auth/login', data);
}

/**
 * P1-08 [BREAKING]: refresh 请求不再传递 refreshToken 参数。
 *
 * 设计意图:
 *   - refresh_token 通过 httpOnly cookie 自动携带(credentials: 'include')
 *   - 后端从 cookie 读取 refresh_token,不再接受 body 中的 refreshToken 字段
 *   - 此函数保留供未来需要主动触发 refresh 的场景(如 token 即将过期时主动刷新)
 *
 * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
 */
export function refreshToken() {
  return post<RefreshTokenResponse>('/auth/refresh');
}

/**
 * P2 安全修复 + P1-08 cookie 模式：调用后端 /auth/logout 清除 httpOnly cookie。
 * 后端同时撤销 refresh token(加入 Redis 黑名单),前端无需也无法读取 token。
 */
export function logout() {
  return post<{ message: string }>('/auth/logout');
}

/**
 * P1-08: 获取当前用户信息(基于 cookie 鉴权)。
 * 供 app.tsx getInitialState 调用,验证 cookie 有效性并初始化认证态。
 */
export function getProfile() {
  return get<UserInfo>('/auth/profile');
}

export function updateProfile(data: { displayName?: string; email?: string; avatarUrl?: string; department?: string }) {
  return put<UserInfo>('/auth/profile', data);
}
