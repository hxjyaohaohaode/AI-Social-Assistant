import axios from 'axios';
import type { AxiosInstance, AxiosRequestConfig, InternalAxiosRequestConfig, AxiosError } from 'axios';
import type { ApiResponse } from '@/types/api';
import { createRefreshCoordinator, resolveUnauthorizedAction } from './refresh-policy';

/**
 * API baseURL 解析策略：
 *   1. 优先读取构建期注入的 process.env.API_BASE_URL（生产环境绝对 URL）
 *   2. 回退到 '/api'（开发环境通过 Umi proxy 转发到后端 localhost:3002）
 *
 * 生产环境：Umi 的 define 配置将 process.env.API_BASE_URL 替换为字面量字符串
 * 开发环境：process.env.API_BASE_URL 为 undefined，使用 '/api' 走本地代理
 */
const API_BASE_URL: string = process.env.API_BASE_URL || '/api';

/**
 * P1-08 [BREAKING]: axios 实例全局配置 credentials: 'include'。
 *
 * 设计意图:
 *   - 认证通过 httpOnly cookie,浏览器自动携带 access_token/refresh_token
 *   - `withCredentials: true` 等价于 fetch 的 `credentials: 'include'`
 *   - 跨域时后端 CORS 必须配置 `Access-Control-Allow-Credentials: true` + 白名单 origin
 *     (P1-07 已在后端 main.ts CORS 配置中实现)
 *
 * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
 *       axios 官方文档 https://axios-http.com/docs/req_config (withCredentials 字段)
 */
const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

/**
 * 请求拦截器 — P1-08: 不再注入 Authorization 头。
 *
 * 设计意图:
 *   - 认证凭据由浏览器自动通过 cookie 携带(withCredentials: true)
 *   - 移除 localStorage 读取 token 的逻辑(XSS 无法窃取 httpOnly cookie)
 *   - 拦截器仅保留透传功能,为后续扩展(如traceId)预留位置
 */
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // P1-08: 认证通过 httpOnly cookie,无需手动注入 Authorization 头
    return config;
  },
  (error) => Promise.reject(error),
);

/**
 * H-01: 单飞刷新协调器 — 并发 401 共享同一次 /auth/refresh 调用。
 *
 * 状态机与重放白名单的判定逻辑全部在 ./refresh-policy 纯函数模块中
 * （便于 Task 6.1 建立前端测试基建后直接补测，不依赖网络层 mock）。
 */
const refreshCoordinator = createRefreshCoordinator();

/** 重放标记：挂在原请求 config 上；重放后再次 401 时据此拒绝二次刷新（防死循环） */
interface ReplayedRequestConfig extends InternalAxiosRequestConfig {
  __authReplayed?: boolean;
}

/**
 * 触发单飞刷新 — 直接用裸 axios 而非 api 实例：
 *   1. 不经过本实例的响应拦截器，/auth/refresh 自身的 401 不会递归触发刷新
 *   2. withCredentials: true 让浏览器携带 httpOnly refresh_token cookie（后端 Path=/auth 限定）
 *   3. 无 body：后端 P1-08 起仅从 cookie 读取 refresh_token，H-01 起响应体也不返回 token
 */
function triggerRefresh(): Promise<void> {
  return refreshCoordinator.run(() =>
    axios
      .post(`${API_BASE_URL}/auth/refresh`, undefined, {
        withCredentials: true,
        timeout: 15000,
      })
      .then(() => undefined),
  );
}

/**
 * 响应拦截器 — H-01: 401 单飞静默刷新 + 原请求重放。
 *
 * 执行链路（与 utils/request-error-handler 的协作）：
 *   1. 本拦截器先注册先执行：401 时优先接管
 *      - refresh 端点自身 401 / 已重放过仍 401 / 不可安全重放的副作用请求(非白名单 POST)
 *        → 不刷新，直接 reject 传播给 request-error-handler（跳转登录页，即登出流程）
 *      - 幂等方法或白名单 POST → 单飞刷新（并发 401 只发 1 次 refresh）
 *        - 刷新成功 → 重放原请求（标记 __authReplayed，重放后再 401 则直接传播，防死循环）
 *        - 刷新失败（cookie 缺失/过期/jti 黑名单）→ 传播原 401 给 request-error-handler 跳登录
 *   2. 非 401 错误直接传播，由 request-error-handler 显示友好提示
 *
 * 设计意图：用户在 access JWT 15 分钟有效期后无感续期，7 天 refresh token 真正生效；
 * 副作用 POST（如创建/发布）不盲目重放，避免重复执行业务动作。
 *
 * 来源: spec deep-harden-fallback-matrix Wave 2 (H-01) / Task 1.6.1
 */
api.interceptors.response.use(
  (response) => response.data,
  async (error: AxiosError<{ message?: string }>) => {
    const status = error.response?.status;
    // H-01: 仅接管 401，其余错误直接交给下游错误处理器
    if (status !== 401) {
      return Promise.reject(error);
    }

    const config = error.config as ReplayedRequestConfig | undefined;
    // 2026-08-23 登录页风暴修复：登录页上的 401 一律不触发 refresh
    //（无 cookie 时 refresh 必败，且会与 redirectToLogin 形成
    // "401→refresh→整页跳转"风暴循环并烧穿 /auth/refresh 限流配额）。
    const onLoginPage =
      typeof window !== 'undefined' && window.location.pathname.startsWith('/login');
    const decision = onLoginPage
      ? 'propagate'
      : resolveUnauthorizedAction({
          method: config?.method,
          url: config?.url,
          alreadyReplayed: Boolean(config?.__authReplayed),
        });

    // propagate 分支：refresh 自身失败 / 已重放过（防死循环）/ 副作用 POST 不可安全重放
    if (decision !== 'refresh') {
      return Promise.reject(error);
    }

    // 单飞刷新：并发 401 在此共享同一个 inflight promise（只发 1 次 /auth/refresh）
    try {
      await triggerRefresh();
    } catch {
      // 刷新失败 → 传播原 401，由 request-error-handler 的 onUnauthorized 跳转登录页
      return Promise.reject(error);
    }

    // 刷新成功 → 重放原请求；标记已重放，重放后仍 401 将落入上方 propagate 分支
    if (config) {
      config.__authReplayed = true;
      return api.request(config as AxiosRequestConfig);
    }
    // 无 config 的异常 401（理论上不可达）保守传播
    return Promise.reject(error);
  },
);

export default api;

export function get<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
  return api.get(url, config);
}

export function post<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
  return api.post(url, data, config);
}

export function put<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
  return api.put(url, data, config);
}

export function patch<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
  return api.patch(url, data, config);
}

export function del<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
  return api.delete(url, config);
}