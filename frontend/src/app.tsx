import React, { Suspense, useEffect, lazy } from 'react';
import { ConfigProvider, App as AntApp, theme as antdTheme, Spin } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import ErrorBoundary from '@/components/ErrorBoundary';
import api from '@/services/api';
import { setupRequestErrorHandler } from '@/utils/request-error-handler';
import { antdThemeToken, nearWhite, neutral, accent } from '@/theme/tokens';
import { startRouteLoad } from '@/utils/route-performance';
import { useAuthStore } from '@/store/useAuthStore';
import type { CapabilitiesData } from '@/services/capabilities';

// ── 任务2.1：重型组件懒加载 ──
// SpriteAssistant 含 SpriteChat、Three.js/WebGL 子组件，体积大
// 用 React.lazy + 动态 import 拆分为独立 chunk，避免进入首屏 bundle
// fallback：右下角浮层 Spin 占位（避免空白闪烁）
const SpriteAssistant = lazy(() => import('@/components/SpriteAssistant'));

const originalError = console.error;
console.error = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].includes('findDOMNode')) return;
  originalError.apply(console, args);
};

/**
 * P1-08 [BREAKING]: getInitialState 基于 httpOnly cookie 有效性初始化认证态。
 *
 * 设计意图:
 *   1. 启动时清除 localStorage 中残留的 access_token/refresh_token(旧版本存储,
 *      已迁移到 httpOnly cookie,前端不可读取)
 *   2. 调用 /auth/profile 端点验证 cookie 有效性:
 *      - 成功:cookie 有效,设置 currentUser(供 access.ts 路由守卫使用)
 *              并同步到 useAuthStore(供组件层使用)
 *      - 失败:cookie 无效或不存在,currentUser 为 null(路由守卫将跳转登录)
 *   3. 此调用在 app 渲染前完成(Umi getInitialState 约定),确保首屏即可正确判断认证态
 *
 * 来源: spec harden-all-audit-findings P1-08 "Requirement: 前端 RBAC 路由声明"
 *       Umi Max v4 getInitialState 官方约定
 */
export async function getInitialState() {
  // P1-08: 清除旧版本残留在 localStorage 的 token(已迁移到 httpOnly cookie)
  // 兼容多种命名:accessToken/refreshToken(旧)与 access_token/refresh_token(更旧)
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');

  // 2026-08-23 登录页风暴修复：登录页不做认证探测。
  // 此前 /login 页启动仍调 /auth/profile → 无 cookie 得 401 → 触发单飞 refresh
  //（同样无 cookie 必败）→ redirectToLogin 整页跳转——而当前已在 /login，
  // 形成"每秒整页重载"的风暴循环（Playwright 实测复现），并连带烧穿
  // /auth/refresh 的限流配额产生 429。登录页用户态必然为空，直接短路返回。
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/login')) {
    useAuthStore.getState().clearUser();
    return { currentUser: null, capabilities: null };
  }

  try {
    const { getProfile } = await import('@/services/auth');
    const res = await getProfile();
    // 同步到 useAuthStore,供组件层通过 useAuthStore 读取用户信息
    useAuthStore.getState().setUser(res.data);
    // Task 2.1: 认证成功后拉取平台能力注册表(与 profile 并行语义,失败静默降级为 null,
    // 能力表不可用时组件层不禁用任何入口,后端权限校验不受影响)
    const capabilities = await loadCapabilities();
    return { currentUser: res.data, capabilities };
  } catch {
    // cookie 无效或 /auth/profile 返回 401:清空 store,currentUser 为 null
    useAuthStore.getState().clearUser();
    return { currentUser: null, capabilities: null };
  }
}

/**
 * Task 2.1: 拉取平台能力注册表(/capabilities)。
 * 静默失败:任何异常返回 null,不阻塞登录初始化。
 */
async function loadCapabilities(): Promise<CapabilitiesData | null> {
  try {
    const { getCapabilities } = await import('@/services/capabilities');
    const res = await getCapabilities();
    return res.data ?? null;
  } catch {
    return null;
  }
}

/**
 * onRouteChange — P1-08: 基于 useAuthStore.user 判断认证态。
 *
 * 设计意图:
 *   - 不再读取 localStorage accessToken(已迁移到 httpOnly cookie)
 *   - 通过 useAuthStore.getState().user 判断是否已登录(getInitialState 已同步)
 *   - 未登录访问受保护路径 → 跳转 /login
 *   - 已登录访问 /login → 跳转 /dashboard(避免重复登录)
 *
 * 注意:路由级权限(access 字段)由 Umi 路由守卫 + access.ts 处理,此处仅做粗粒度判断
 */
export function onRouteChange({ location }: { location: { pathname: string } }) {
  // 任务6.2：记录路由加载开始时间
  startRouteLoad(location.pathname);

  const { user } = useAuthStore.getState();
  const publicPaths = ['/login'];
  if (!user && !publicPaths.includes(location.pathname)) {
    window.location.href = '/login';
  }
  if (user && location.pathname === '/login') {
    window.location.href = '/dashboard';
  }
}

const NotifyBridge: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const app = AntApp.useApp();

  useEffect(() => {
    // 注册统一请求错误处理器：注入 antd message.error 作为通知函数
    // setupRequestErrorHandler 内部有 isRegistered 单例保护，不会重复注册
    setupRequestErrorHandler(api, {
      notify: (msg: string) => app.message.error(msg),
    });
  }, [app.message]);

  return <>{children}</>;
};

const AppThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
  }, []);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: antdTheme.defaultAlgorithm,
        // antdThemeToken 为单一事实源（与 .umirc.ts antd.token 同源），消除功能色双源漂移
        token: antdThemeToken,
        components: {
          Card: {
            colorBgContainer: nearWhite.warm,
            colorBorderSecondary: neutral.n100,
          },
          Table: {
            colorBgContainer: nearWhite.warm,
            headerBg: nearWhite.mist,
            rowHoverBg: nearWhite.cloud,
          },
          Modal: {
            contentBg: nearWhite.warm,
            headerBg: nearWhite.warm,
          },
          Drawer: {
            colorBgElevated: nearWhite.oat,
          },
          Input: {
            colorBgContainer: nearWhite.warm,
          },
          Select: {
            colorBgContainer: nearWhite.warm,
            optionSelectedBg: accent.primaryBg,
          },
        },
      }}
    >
      <AntApp>
        <NotifyBridge>{children}</NotifyBridge>
      </AntApp>
    </ConfigProvider>
  );
};

export function rootContainer(container: React.ReactNode) {
  return (
    <ErrorBoundary>
      <AppThemeProvider>
        {container}
        {/* 任务2.1：SpriteAssistant 懒加载，fallback 为右下角 Spin 占位 */}
        <Suspense
          fallback={
            <div
              style={{
                position: 'fixed',
                right: 24,
                bottom: 24,
                width: 56,
                height: 56,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--color-bg-card, #F5F3EF)',
                boxShadow: 'var(--shadow-card, 0 1px 3px rgba(26,26,30,0.04))',
                zIndex: 9999,
              }}
              aria-busy="true"
              aria-label="智能助手加载中"
            >
              <Spin size="small" />
            </div>
          }
        >
          <SpriteAssistant />
        </Suspense>
      </AppThemeProvider>
    </ErrorBoundary>
  );
}
