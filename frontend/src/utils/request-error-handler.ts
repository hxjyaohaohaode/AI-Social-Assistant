/**
 * 统一请求错误处理工具
 *
 * 设计意图（依据《顺势而为智能体规则.md》第二章全局架构约束）：
 *   1. 集中管理所有 axios 响应错误的友好提示，避免错误处理逻辑散落
 *   2. 与 services/api.ts 配合职责分离：
 *      - services/api.ts 拦截器：仅处理 401 token 刷新（业务逻辑）
 *      - 本工具拦截器：处理所有错误的友好提示与跳转（UI 层）
 *   3. 执行顺序：services/api.ts 拦截器先注册先执行，本工具拦截器后注册后执行
 *      - 401 刷新成功：重试原请求，不会进入本工具拦截器
 *      - 401 刷新失败：reject 进入本工具拦截器，统一跳转登录页
 *   4. 通过参数注入 notify 函数，避免与 services/api.ts 形成循环依赖
 *
 * 信息时效：截至 2026-07-19，基于 axios 1.x 官方文档
 * 来源：https://axios-http.com/docs/interceptors
 */
import type { AxiosInstance, AxiosError } from 'axios';
import { useAuthStore } from '@/store/useAuthStore';

/** 通知函数类型（与 antd message.error 签名兼容） */
export type NotifyFn = (msg: string) => void;

/** setupRequestErrorHandler 的配置选项 */
export interface RequestErrorHandlerOptions {
  /** 错误消息通知函数（通常为 antd message.error） */
  notify: NotifyFn;
  /** 401 未授权时的回调（通常为跳转登录页），未提供则使用默认 redirectToLogin */
  onUnauthorized?: () => void;
}

/**
 * 友好化消息映射
 *
 * 设计意图：
 *   - 400 透传原始消息（业务校验、参数错误需让用户看到具体原因）
 *   - 401/403/404/429/5xx 提供友好提示，避免暴露技术细节
 */
const FRIENDLY_MESSAGE: Record<number, string> = {
  401: '登录已过期，请重新登录',
  403: '权限不足，请联系管理员',
  404: '资源不存在或已被删除',
  429: '操作过于频繁，请稍后再试',
  500: '服务开小差了，请稍后重试',
  502: '网关异常，请稍后重试',
  503: '服务暂时不可用，请稍后重试',
  504: '网络不稳定，请检查网络后重试',
};

/** 后端统一响应体（与 types/api.ts 的 ErrorResponse 保持一致） */
interface ServerErrorData {
  message?: string;
}

/**
 * 根据状态码获取友好消息
 * @param status HTTP 状态码
 * @param serverMessage 后端返回的原始消息（用于 400 透传）
 */
export function getFriendlyMessage(status: number, serverMessage?: string): string {
  // 400 透传原始消息（业务校验信息需让用户看到）
  if (status === 400) return serverMessage || '请求参数有误';
  return FRIENDLY_MESSAGE[status] || serverMessage || '请求失败，请稍后重试';
}

/** 判断是否为超时错误（axios 超时码为 ECONNABORTED） */
export function isTimeoutError(error: AxiosError): boolean {
  if (error.code === 'ECONNABORTED') return true;
  return /timeout/i.test(error.message);
}

/** 判断是否为网络错误（无响应且非超时） */
export function isNetworkError(error: AxiosError): boolean {
  return !error.response && !isTimeoutError(error);
}

/**
 * 跳转登录页 — P1-08: 不再清除 localStorage(已无 token 残留)。
 *
 * 设计意图:
 *   - httpOnly cookie 无法通过 JS 清除,由后端 /auth/logout 或 cookie 自然过期处理
 *   - 401 跳转登录后,用户重新登录会刷新 cookie(后端 Set-Cookie 覆盖旧值)
 *   - 使用 location.href 强制刷新,确保所有 React 状态与 zustand store 被重置
 *
 * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
 */
export function redirectToLogin(): void {
  // 2026-08-22 修复：跳转登录前先清空本地用户态。
  // 若不清空，location.href 跳转完成前的瞬间 useAuthStore.user 仍非 null，
  // onRouteChange 守卫可能误判"已登录"造成 /login 与 /dashboard 循环跳转；
  // 显式 clearUser 保证守卫在任意时序下都能正确识别未登录状态。
  useAuthStore.getState().clearUser();
  // 2026-08-23 风暴防线：已在登录页则不再导航。
  // location.href='/login' 在当前页就是 /login 时仍会整页重载，任何在此期间
  // 发出的 401 都会再次触发本函数，形成无限重载循环（实测复现）。
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/login')) {
    return;
  }
  // P1-08: 不再操作 localStorage(token 已迁移到 httpOnly cookie)
  // 使用 location.href 强制刷新,确保所有状态被重置
  window.location.href = '/login';
}

/** 防止重复注册拦截器的标志（模块级单例） */
let isRegistered = false;

/**
 * 注册响应错误拦截器
 *
 * 在 app.tsx 中调用以注册统一的错误处理拦截器。
 * 必须在 services/api.ts 的拦截器之后注册，以便 services/api.ts 先处理 401 token 刷新。
 *
 * @param api axios 实例
 * @param options 配置选项（notify 必填，onUnauthorized 可选）
 */
export function setupRequestErrorHandler(
  api: AxiosInstance,
  options: RequestErrorHandlerOptions,
): void {
  // 防止重复注册（React StrictMode 或多次调用时）
  if (isRegistered) return;
  isRegistered = true;

  const { notify, onUnauthorized = redirectToLogin } = options;

  api.interceptors.response.use(
    // 成功响应直接透传
    (response) => response,
    (error: AxiosError<ServerErrorData>) => {
      // 网络错误（无 response）：区分超时与连接失败
      if (isNetworkError(error)) {
        notify('网络连接失败，请检查网络后重试');
        return Promise.reject(error);
      }
      if (isTimeoutError(error)) {
        notify('网络不稳定，请检查网络后重试');
        return Promise.reject(error);
      }

      const status = error.response?.status;
      if (!status) {
        notify('请求失败，请稍后重试');
        return Promise.reject(error);
      }

      // 401 未授权：services/api.ts 已尝试 token 刷新，失败后到这里统一跳转
      if (status === 401) {
        onUnauthorized();
        return Promise.reject(error);
      }

      // 其他错误显示友好消息（400 透传 serverMessage）
      const serverMessage = error.response?.data?.message;
      notify(getFriendlyMessage(status, serverMessage));
      return Promise.reject(error);
    },
  );
}
