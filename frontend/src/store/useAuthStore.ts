import { create } from 'zustand';
import { login as loginApi, logout as logoutApi } from '@/services/auth';
import type { UserInfo } from '@/types/api';

/**
 * P1-08 [BREAKING]: 前端不再持有 access/refresh token 字符串。
 *
 * 设计意图:
 *   - 认证令牌全部走 httpOnly + Secure + SameSite=Lax cookie,前端无法读取(XSS 防护)
 *   - 本 store 仅存用户基本信息(id/email/username/roleCodes 等),用于 UI 展示与权限判断
 *   - 认证态判断基于 `user != null`,而非 token 是否存在
 *   - login/logout 仅调用后端 API(cookie 由后端 Set-Cookie/Clear-Cookie 管理)
 *
 * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
 * 信息时效: 截至 2026-07-30
 */
interface AuthState {
  /** 当前已认证用户信息;null 表示未登录(基于 cookie 有效性,由 /auth/profile 校验) */
  user: UserInfo | null;
  /** 派生认证态:与 user 同步更新(login setUser→true,logout clearUser→false) */
  isAuthenticated: boolean;
  /** 登录:调用后端 /auth/login,后端 Set-Cookie,前端仅更新用户信息 */
  login: (username: string, password: string) => Promise<void>;
  /** 登出:调用后端 /auth/logout 清除 cookie,前端清空用户信息 */
  logout: () => Promise<void>;
  /** 设置当前用户(由 getInitialState 调 /auth/profile 后同步,或登录成功后设置) */
  setUser: (user: UserInfo) => void;
  /** 清空当前用户(登出或 cookie 失效时调用) */
  clearUser: () => void;
  /** 判断当前用户是否持有指定角色 code(与后端 JWT role_codes 字段对齐) */
  hasRole: (code: string) => boolean;
  /**
   * 判断当前用户是否持有指定权限 code。
   *
   * 注意:当前 UserInfo 不单独持有 permissions 数组(后端 AuthUserResponse 仅返回 roleCodes)。
   * 此函数暂基于 roleCodes 简化判断:super_admin 视为通配,其他角色需精确匹配 code。
   * 后续若后端扩展返回 permissions 字段,可改为基于 permissions 数组判断。
   */
  hasPermission: (code: string) => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,

  login: async (username: string, password: string) => {
    // P1-08: 后端 Set-Cookie 由浏览器自动存储,前端响应体仅含 user(不含 token 字符串)
    const result = await loginApi({ username, password });
    const user = result.data.user;
    set({
      user,
      isAuthenticated: true,
    });
  },

  /**
   * P2 安全修复 + P1-08 cookie 模式:
   *   - 调用后端 /auth/logout 清除 httpOnly cookie(后端同时撤销 refresh token 加入 Redis 黑名单)
   *   - 即使后端调用失败也必须清空本地用户状态,防止 UI 显示已登录但实际未认证
   *   - 不再操作 localStorage(已无 token 残留)
   */
  logout: async () => {
    try {
      await logoutApi();
    } catch {
      // 后端调用失败不阻断登出流程,仍需清空本地状态
    }
    set({
      user: null,
      isAuthenticated: false,
    });
  },

  setUser: (user: UserInfo) => set({ user, isAuthenticated: true }),
  clearUser: () => set({ user: null, isAuthenticated: false }),

  hasRole: (code: string) => {
    const { user } = get();
    if (!user) return false;
    const roleCodes = Array.isArray(user.roleCodes) ? user.roleCodes : [];
    return roleCodes.includes(code);
  },

  hasPermission: (code: string) => {
    const { user } = get();
    if (!user) return false;
    const roleCodes = Array.isArray(user.roleCodes) ? user.roleCodes : [];
    // super_admin 持有通配权限
    if (roleCodes.includes('super_admin')) return true;
    // 其他角色:基于 roleCodes 简化判断(后续可扩展为 permissions 数组)
    return roleCodes.includes(code);
  },
}));
