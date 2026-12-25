/**
 * 401 单飞刷新策略 — 纯函数模块（H-01 / Task 1.6）
 *
 * 设计意图：
 *   1. 本模块不依赖 DOM / axios / window，全部为纯函数与纯状态容器工厂，
 *      使"是否可安全重放"与"单飞刷新状态机"可在无浏览器环境下直接单测
 *      （前端测试基建由 Task 6.1 统一建立，届时直接对本文件补测，无需 mock 网络层）。
 *   2. services/api.ts 的 401 响应拦截器只做"决策 + 执行"，策略判定全部委托本模块，
 *      保证策略演进（白名单增删、状态机调整）只改这一处。
 *
 * 来源: spec deep-harden-fallback-matrix Wave 2 (H-01) / Task 1.6.1
 * 信息时效：截至 2026-08-14（白名单基于当日对 frontend/src/services 目录 POST 调用的全量复核）
 */

/**
 * 幂等方法白名单：GET/HEAD/PUT/DELETE/OPTIONS 重放不改变服务器语义状态
 * （PUT/DELETE 幂等性依据 RFC 9110 §9.2.2）。PATCH 不在白名单（非幂等）。
 */
export const REPLAYABLE_METHODS: ReadonlySet<string> = new Set([
  'get',
  'head',
  'put',
  'delete',
  'options',
]);

/**
 * 查询语义 POST 白名单：仅读取/计算、无副作用的 POST，401 刷新成功后可安全重放。
 *
 * 判定依据（2026-08-14 对 frontend/src/services 目录全部 post() 调用逐一复核）：
 *   - 搜索/查询类：audit 检索、平台搜索、语义搜索
 *   - 推荐/分析类：选题推荐、爆款分析、账号推荐
 * 明确排除（有副作用，401 后不重放、直接走登出流程）：
 *   - 生成类 /ai/<task>/generate、/ai/pipeline/、/ai/tts/（通配各子路径）
 *   - 创建类 /topics、/users、/matrix/accounts、/scrm/*
 *   - 审核类 /review/*、发布类 /publish/*、状态变更类 /notifications/*、/auth/logout 等
 */
export const REPLAYABLE_POST_URLS: ReadonlySet<string> = new Set([
  '/topics/recommend',
  '/topics/viral-analyze',
  '/sprite-assistant/audit/search',
  '/sprite-assistant/search/xiaohongshu',
  '/sprite-assistant/search/douyin',
  '/sprite-assistant/search/web-hotspot',
  '/sprite-assistant/search/multi',
  '/smart-assets/semantic-search',
  '/matrix/accounts/recommend',
]);

/** refresh 端点路径（axios config.url 形式，不含 baseURL） */
export const REFRESH_ENDPOINT = '/auth/refresh';

/**
 * 判断请求 URL 是否指向 refresh 端点自身。
 * refresh 请求自身的 401 绝不能再触发刷新（否则无限递归），
 * 应直接传播给错误处理器走登出流程。
 */
export function isRefreshEndpoint(url: string | undefined): boolean {
  if (!url) return false;
  return url === REFRESH_ENDPOINT || url.endsWith(REFRESH_ENDPOINT);
}

/**
 * 判断一个请求在 401 刷新成功后是否可安全重放。
 *
 * 规则（按优先级）：
 *   1. refresh 端点自身：不可重放（自身失败即刷新链路失败）
 *   2. 幂等方法（含大小写归一）：可重放
 *   3. 查询语义 POST 白名单（精确匹配，含可选查询串剥离）：可重放
 *   4. 其余 POST/PATCH：不可重放（副作用风险，宁可直接登出让用户重试）
 */
export function isReplayableRequest(method: string | undefined, url: string | undefined): boolean {
  if (isRefreshEndpoint(url)) return false;
  const normalizedMethod = (method ?? 'get').toLowerCase();
  if (REPLAYABLE_METHODS.has(normalizedMethod)) return true;
  if (normalizedMethod !== 'post') return false;
  if (!url) return false;
  const pathOnly = url.split('?')[0];
  return REPLAYABLE_POST_URLS.has(pathOnly);
}

/** 401 处理决策：拦截器据此决定下一步动作 */
export type UnauthorizedAction =
  /** 触发/共享单飞刷新，成功后重放原请求 */
  | 'refresh'
  /** 不做刷新处理，直接把 401 reject 传播给下游错误处理器（跳登录页，即登出流程） */
  | 'propagate';

export interface UnauthorizedDecisionInput {
  /** 原请求方法（axios config.method） */
  method: string | undefined;
  /** 原请求 URL（axios config.url，不含 baseURL） */
  url: string | undefined;
  /** 该请求是否已重放过一次（防死循环：重放后仍 401 说明刷新无效或权限确实不足） */
  alreadyReplayed: boolean;
}

/**
 * 401 决策状态机 — 拦截器唯一决策入口。
 *
 * 状态转移表：
 *   - refresh 端点自身 401            → propagate（防止刷新递归；无 cookie/已失效即登出）
 *   - 已重放过(alreadyReplayed)的 401 → propagate（防死循环：一次刷新机会已用尽）
 *   - 可安全重放的请求                → refresh（单飞共享，成功后重放）
 *   - 不可重放请求（副作用 POST 等）  → propagate（走登出流程，用户重新登录后自行重试）
 */
export function resolveUnauthorizedAction(input: UnauthorizedDecisionInput): UnauthorizedAction {
  if (isRefreshEndpoint(input.url)) return 'propagate';
  if (input.alreadyReplayed) return 'propagate';
  if (isReplayableRequest(input.method, input.url)) return 'refresh';
  return 'propagate';
}

/**
 * 单飞刷新协调器 — 纯状态容器工厂（无网络依赖，刷新动作由调用方注入）。
 *
 * 不变量：
 *   1. 任意时刻至多一个 inflight 刷新 promise（并发 401 共享同一 promise，
 *      5 个并发请求只触发 1 次 doRefresh —— Task 1.6.4 场景）
 *   2. 刷新结束（无论成败）立即清空 inflight，下一次 401 可再次触发
 *   3. doRefresh 失败时，所有等待者收到同一个 rejection
 */
export interface RefreshCoordinator {
  /** 是否有刷新正在进行 */
  isRefreshing(): boolean;
  /** 触发或共享进行中的刷新；resolve 表示刷新成功，reject 表示刷新失败 */
  run(doRefresh: () => Promise<void>): Promise<void>;
}

export function createRefreshCoordinator(): RefreshCoordinator {
  let inflight: Promise<void> | null = null;
  return {
    isRefreshing: () => inflight !== null,
    run(doRefresh: () => Promise<void>): Promise<void> {
      if (inflight === null) {
        inflight = doRefresh().finally(() => {
          inflight = null;
        });
      }
      return inflight;
    },
  };
}