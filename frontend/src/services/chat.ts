import type { ChatMessage } from '@/store/useSpriteStore';
import { getApiKeys } from '@/services/api-keys';
import type { ApiKey } from '@/services/api-keys';
import { getProfile } from '@/services/auth';
import { getAccounts } from '@/services/matrix';
import { getContentList } from '@/services/content';
import { getCollectionTasks } from '@/services/collection';
import type { CollectionTask } from '@/services/collection';
import { getPublishRecords } from '@/services/publish';
import { getSystemSettings } from '@/services/settings';
import { getLeads } from '@/services/leads';
import { getSessions } from '@/services/customer-service-v2';
import { listTodayFollowupTasks } from '@/services/customer-followup';
import { getAssets } from '@/services/assets';
import { listTopics } from '@/services/topic-planner';
import { getAiTasks } from '@/services/ai';
import type { AiTask } from '@/types/ai';
import { getUsers } from '@/services/users';
import { getOverview } from '@/services/analytics';

/**
 * 列表/对象响应的安全提取器。
 *
 * 设计意图：
 *   - 后端 axios 拦截器统一返回 ApiResponse<T> = { code, message, data: T }
 *   - 但历史代码使用 `as any` 兼容多种形态（裸数组、{items,total}、{data:{items,total}}）
 *   - 本辅助函数以类型守卫方式安全提取，消除所有 `as any` 断言
 *
 * 兼容形态：
 *   1. 裸数组：T[]                         → total = arr.length
 *   2. 列表对象：{ items, total }            → 直接返回
 *   3. ApiResponse 包裹：{ data: { items, total } } → 解包 data
 *   4. ApiResponse 包裹裸数组：{ data: T[] }  → total = data.length
 */
function extractListMetrics<T>(resp: unknown): { items: T[]; total: number } {
  if (!resp) return { items: [], total: 0 };

  // 形态 1：裸数组
  if (Array.isArray(resp)) {
    return { items: resp as T[], total: resp.length };
  }

  if (typeof resp !== 'object') return { items: [], total: 0 };
  const obj = resp as Record<string, unknown>;

  // 形态 2：直接 { items, total }
  if (Array.isArray(obj.items)) {
    const total = typeof obj.total === 'number' ? obj.total : (obj.items as unknown[]).length;
    return { items: obj.items as T[], total };
  }
  if (typeof obj.total === 'number' && !obj.data) {
    return { items: [], total: obj.total };
  }

  // 形态 3 & 4：ApiResponse 包裹
  const data = obj.data;
  if (data && typeof data === 'object') {
    if (Array.isArray(data)) {
      return { items: data as T[], total: data.length };
    }
    const dataObj = data as Record<string, unknown>;
    if (Array.isArray(dataObj.items)) {
      const total = typeof dataObj.total === 'number'
        ? dataObj.total
        : (dataObj.items as unknown[]).length;
      return { items: dataObj.items as T[], total };
    }
    if (typeof dataObj.total === 'number') {
      return { items: [], total: dataObj.total };
    }
  }

  return { items: [], total: 0 };
}

/**
 * 从 ApiResponse<T> 形态的响应中安全提取 data 字段。
 * 兼容 data 字段缺失或响应本身就是数据对象的场景。
 */
function extractData<T>(resp: unknown): T | null {
  if (!resp || typeof resp !== 'object') return null;
  const obj = resp as Record<string, unknown>;
  if ('data' in obj && obj.data !== undefined && obj.data !== null) {
    return obj.data as T;
  }
  return obj as T;
}

interface PageContext {
  currentPage: string;
  pageTitle: string;
  pageIntent: string;
  dataSummary: string;
  urlParams: string;
}

interface UserContext {
  userDisplayName: string;
  userRole: string;
  userId: string;
}

interface SystemContext {
  apiKeysStatus?: Record<string, { configured: boolean; provider: string }>;
  boundAccountCount?: number;
  contentCount?: number;
  hasActiveCollectionTasks?: boolean;
  hasScheduledPublishes?: boolean;
  systemConfigSummary?: string;
  /** 线索总数（未转化） */
  leadCount?: number;
  /** 客服未关闭会话数 */
  customerServiceOpenCount?: number;
  /** 今日待跟进任务数 */
  followUpTodayCount?: number;
  /** 素材库资源总数 */
  assetCount?: number;
  /** 选题规划总数 */
  topicCount?: number;
  /** AI 任务进行中数量 */
  aiTaskActiveCount?: number;
  /** 团队成员数量 */
  teamMemberCount?: number;
  /** 仪表盘核心指标摘要 */
  dashboardSummary?: string;
}

interface ChatContext {
  page?: PageContext;
  user?: UserContext;
  system?: SystemContext;
  currentPage?: string;
  pageTitle?: string;
  userRole?: string;
  urlParams?: string;
  userDisplayName?: string;
  apiKeysStatus?: Record<string, { configured: boolean; provider: string }>;
}

// 2026-08-22 修复：与 services/api.ts 同源真相，统一走构建期 define 注入的
// process.env.API_BASE_URL（生产为绝对 URL 或 '/api'，开发回退 '/api' 走 Umi proxy）。
// 此前硬编码 ''（同源假设）在生产反代场景下会导致 AI 助手请求打到错误路径。
const API_BASE_URL: string = process.env.API_BASE_URL || '/api';

const providerMap: Record<string, string> = {
  deepseek: 'DeepSeek',
  kling: '可灵Kling',
  jimeng: '即梦Jimeng',
  tongyi_wanxiang: '通义万相',
  mimo: 'MiMo',
  coze: 'Coze',
};

let cachedApiKeysStatus: Record<string, { configured: boolean; provider: string }> | null = null;
let cachedUserDisplayName = '';
let cachedUserRole = '';
let cachedUserId = '';
let cachedAt = 0;

let cachedSystemState: {
  boundAccountCount: number;
  contentCount: number;
  hasActiveCollectionTasks: boolean;
  hasScheduledPublishes: boolean;
  systemConfigSummary: string;
  leadCount: number;
  customerServiceOpenCount: number;
  followUpTodayCount: number;
  assetCount: number;
  topicCount: number;
  aiTaskActiveCount: number;
  teamMemberCount: number;
  dashboardSummary: string;
} | null = null;
let cachedSystemStateAt = 0;
const SYSTEM_STATE_CACHE_MS = 60000;

function detectPageIntent(pathname: string, _urlParams: string): string {
  if (pathname === '/content/create' || pathname.includes('/content/') && pathname.endsWith('/create')) {
    return 'creating_content';
  }
  if (/\/content\/[^/]+\/edit/.test(pathname)) {
    return 'editing_content';
  }
  if (/\/content\/[^/]+\/detail/.test(pathname)) {
    return 'viewing_content_detail';
  }
  if (pathname === '/content/list') {
    return 'browsing_content_list';
  }
  if (pathname === '/dashboard') {
    return 'viewing_dashboard';
  }
  if (pathname === '/ai-studio/image') {
    return 'generating_image';
  }
  if (pathname === '/ai-studio/video') {
    return 'generating_video';
  }
  if (pathname === '/ai-studio/history') {
    return 'viewing_generation_history';
  }
  if (pathname === '/ai-studio/mixcut') {
    return 'creating_mixcut';
  }
  if (pathname === '/ai-studio/viral-replicator') {
    return 'replicating_viral_content';
  }
  if (pathname === '/collection/tasks') {
    return 'managing_collection_tasks';
  }
  if (pathname === '/collection/results') {
    return 'viewing_collection_results';
  }
  if (pathname === '/collection/analytics') {
    return 'viewing_collection_analytics';
  }
  if (pathname === '/collection/competitor') {
    return 'analyzing_competitors';
  }
  if (pathname === '/matrix/accounts') {
    return 'managing_accounts';
  }
  if (pathname === '/matrix/groups') {
    return 'managing_groups';
  }
  if (pathname === '/matrix/publish') {
    return 'managing_publishes';
  }
  if (pathname === '/matrix/monitoring') {
    return 'monitoring_account_health';
  }
  if (pathname === '/assets/images') {
    return 'managing_image_assets';
  }
  if (pathname === '/assets/videos') {
    return 'managing_video_assets';
  }
  if (pathname === '/leads/inbox') {
    return 'viewing_leads_inbox';
  }
  if (pathname === '/leads/scoring') {
    return 'viewing_leads_scoring';
  }
  if (pathname === '/customer-service') {
    return 'handling_customer_service';
  }
  if (pathname.startsWith('/reports')) {
    return 'viewing_reports';
  }
  if (pathname === '/settings/profile') {
    return 'editing_profile';
  }
  if (pathname === '/settings/api-keys') {
    return 'managing_api_keys';
  }
  if (pathname === '/settings/platform') {
    return 'configuring_platform_oauth';
  }
  if (pathname === '/settings/system') {
    return 'configuring_system';
  }
  return 'general_navigation';
}

function buildPageDataSummary(pathname: string, urlParams: string): string {
  const params = urlParams ? `URL参数: ${urlParams}` : '';
  const routeData = urlParams ? matchRouteData(pathname) : '';

  if (params) return params;
  return routeData;
}

function matchRouteData(pathname: string): string {
  const contentDetailMatch = pathname.match(/\/content\/([^/]+)\/detail/);
  if (contentDetailMatch) {
    return `内容详情页，内容ID: ${contentDetailMatch[1]}`;
  }
  const contentEditMatch = pathname.match(/\/content\/([^/]+)\/edit/);
  if (contentEditMatch) {
    return `编辑内容页，内容ID: ${contentEditMatch[1]}`;
  }
  return '';
}

function getCachedSystemState() {
  return cachedSystemState;
}

async function refreshSystemStateInBackground(): Promise<void> {
  const now = Date.now();
  if (cachedSystemStateAt && now - cachedSystemStateAt < SYSTEM_STATE_CACHE_MS) {
    return;
  }

  try {
    // 并行获取所有数据源，单个失败不影响整体
    const results = await Promise.allSettled([
      getAccounts({ page: 1, pageSize: 1 }).catch(() => null),
      getContentList({ page: 1, pageSize: 1 }).catch(() => null),
      getCollectionTasks({ page: 1, pageSize: 50 }).catch(() => null),
      getPublishRecords({ page: 1, pageSize: 1, status: 'queued' }).catch(() => null),
      getSystemSettings().catch(() => null),
      // 扩展同步：线索、客服、跟进、素材、选题、AI任务、团队、仪表盘
      getLeads({ page: 1, pageSize: 1 }).catch(() => null),
      // 客服会话总数（迁移说明：原 ai-customer-service 模块的 /conversations?status=open 接口已删除，
      // 改用 customer-service-v2 的 getSessions 不带 status 过滤，获取会话总数作为 AI 助手上下文指标）
      getSessions({ page: 1, pageSize: 1 }).catch(() => null),
      listTodayFollowupTasks().catch(() => null),
      getAssets({ page: 1, pageSize: 1 }).catch(() => null),
      listTopics({ page: 1, pageSize: 1 }).catch(() => null),
      getAiTasks({ page: 1, pageSize: 50, status: 'processing' }).catch(() => null),
      getUsers({ page: 1, limit: 1 }).catch(() => null),
      getOverview().catch(() => null),
    ]);

    const accountsData = results[0].status === 'fulfilled' ? results[0].value : null;
    const contentData = results[1].status === 'fulfilled' ? results[1].value : null;
    const collectionData = results[2].status === 'fulfilled' ? results[2].value : null;
    const publishData = results[3].status === 'fulfilled' ? results[3].value : null;
    const settingsDataRaw = results[4].status === 'fulfilled' ? results[4].value : null;
    const leadsDataRaw = results[5].status === 'fulfilled' ? results[5].value : null;
    const conversationsDataRaw = results[6].status === 'fulfilled' ? results[6].value : null;
    const followUpDataRaw = results[7].status === 'fulfilled' ? results[7].value : null;
    const assetsDataRaw = results[8].status === 'fulfilled' ? results[8].value : null;
    const topicsDataRaw = results[9].status === 'fulfilled' ? results[9].value : null;
    const aiTasksDataRaw = results[10].status === 'fulfilled' ? results[10].value : null;
    const usersDataRaw = results[11].status === 'fulfilled' ? results[11].value : null;
    const overviewDataRaw = results[12].status === 'fulfilled' ? results[12].value : null;

    // 各业务模块列表响应的统一类型安全提取（消除 as any 断言）
    // 兼容 ApiResponse<{items,total}> / 裸数组 / {items,total} 三种形态
    let boundAccountCount = extractListMetrics<unknown>(accountsData).total;

    let contentCount = extractListMetrics<unknown>(contentData).total;

    const collectionMetrics = extractListMetrics<CollectionTask>(collectionData);
    let hasActiveCollectionTasks = collectionMetrics.items.some((t) => t.isEnabled !== false);

    let hasScheduledPublishes = extractListMetrics<unknown>(publishData).total > 0;

    let systemConfigSummary = '';
    const systemConfig = extractData<Record<string, unknown>>(settingsDataRaw);
    if (systemConfig) {
      const parts: string[] = [];
      if (systemConfig.siteName) parts.push(`站点名:${systemConfig.siteName}`);
      if (systemConfig.defaultPlatform) parts.push(`默认平台:${systemConfig.defaultPlatform}`);
      if (systemConfig.autoPublish !== undefined) parts.push(`自动发布:${systemConfig.autoPublish ? '开启' : '关闭'}`);
      if (systemConfig.contentReviewEnabled !== undefined) parts.push(`内容审核:${systemConfig.contentReviewEnabled ? '开启' : '关闭'}`);
      if (systemConfig.maxConcurrentTasks !== undefined) parts.push(`最大并发:${systemConfig.maxConcurrentTasks}`);
      const douyinConfigured = !!(systemConfig['DOUYIN_CLIENT_KEY'] && systemConfig['DOUYIN_CLIENT_SECRET']);
      parts.push(`抖音OAuth:${douyinConfigured ? '已配置' : '未配置'}`);
      systemConfigSummary = parts.join(', ');
    }

    // 线索总数
    let leadCount = extractListMetrics<unknown>(leadsDataRaw).total;

    // 客服未关闭会话数
    let customerServiceOpenCount = extractListMetrics<unknown>(conversationsDataRaw).total;

    // 今日待跟进任务数
    let followUpTodayCount = extractListMetrics<unknown>(followUpDataRaw).items.length;

    // 素材库资源总数
    let assetCount = extractListMetrics<unknown>(assetsDataRaw).total;

    // 选题规划总数
    let topicCount = extractListMetrics<unknown>(topicsDataRaw).total;

    // AI 任务进行中数量（pending/submitted/processing 都视为活跃）
    const aiTaskMetrics = extractListMetrics<AiTask>(aiTasksDataRaw);
    let aiTaskActiveCount = aiTaskMetrics.items.filter(
      (t) => t.status === 'pending' || t.status === 'submitted' || t.status === 'processing',
    ).length;

    // 团队成员数量
    let teamMemberCount = extractListMetrics<unknown>(usersDataRaw).total;

    // 仪表盘核心指标摘要
    // P0-09: getOverview 返回 AnalyticsResult<DashboardOverview>，需解包 .data.data
    let dashboardSummary = '';
    const overviewResult = extractData<{ data: Record<string, unknown> | null; partial: boolean }>(overviewDataRaw);
    const overview = overviewResult?.data ?? null;
    if (overview) {
      const parts: string[] = [];
      if (overview.totalFollowers !== undefined) parts.push(`总粉丝:${overview.totalFollowers}`);
      if (overview.totalContent !== undefined) parts.push(`总内容:${overview.totalContent}`);
      if (overview.totalPublishes !== undefined) parts.push(`总发布:${overview.totalPublishes}`);
      if (overview.totalLeads !== undefined) parts.push(`总线索:${overview.totalLeads}`);
      if (overview.todayPublishes !== undefined) parts.push(`今日发布:${overview.todayPublishes}`);
      if (overview.weeklyGrowth !== undefined) parts.push(`周增长:${overview.weeklyGrowth}`);
      dashboardSummary = parts.join(', ');
    }

    cachedSystemState = {
      boundAccountCount,
      contentCount,
      hasActiveCollectionTasks,
      hasScheduledPublishes,
      systemConfigSummary,
      leadCount,
      customerServiceOpenCount,
      followUpTodayCount,
      assetCount,
      topicCount,
      aiTaskActiveCount,
      teamMemberCount,
      dashboardSummary,
    };
    cachedSystemStateAt = now;
  } catch {
    // 静默失败，保留旧缓存
  }
}

export async function getCurrentContext(): Promise<ChatContext> {
  const now = Date.now();
  if (now - cachedAt > 30000) {
    try {
      const [profileRes, keysRes] = await Promise.all([
        getProfile().catch(() => null),
        getApiKeys(1, 100).catch(() => null),
      ]);

      if (profileRes) {
        // getProfile 返回 ApiResponse<UserInfo>，统一通过 extractData 解包
        const profile = extractData<{
          displayName?: string;
          roles?: Array<{ name?: string }>;
          id?: string;
        }>(profileRes);
        if (profile) {
          cachedUserDisplayName = profile.displayName || '';
          cachedUserRole = profile.roles?.[0]?.name || '';
          cachedUserId = profile.id || '';
        }
      }

      if (keysRes) {
        // getApiKeys 返回 ApiResponse<{items: ApiKey[]; total: number}>
        const items = extractListMetrics<ApiKey>(keysRes).items;
        const status: Record<string, { configured: boolean; provider: string }> = {};
        const allProviders = ['deepseek', 'kling', 'jimeng', 'tongyi_wanxiang', 'mimo', 'coze'];
        for (const p of allProviders) {
          const has = items.some((k) => k.provider === p && k.isActive);
          status[p] = { configured: has, provider: providerMap[p] || p };
        }
        cachedApiKeysStatus = status;
      }
    } catch {
      // 静默失败，使用缓存值
    }
    cachedAt = now;
  }

  const pathname = window.location.pathname;
  const title = document.title;
  const urlParams = window.location.search;
  const intent = detectPageIntent(pathname, urlParams);
  const dataSummary = buildPageDataSummary(pathname, urlParams);

  refreshSystemStateInBackground();

  const systemState = getCachedSystemState();

  const pageCtx: PageContext = {
    currentPage: pathname,
    pageTitle: title,
    pageIntent: intent,
    dataSummary,
    urlParams,
  };

  const userCtx: UserContext = {
    userDisplayName: cachedUserDisplayName,
    userRole: cachedUserRole,
    userId: cachedUserId,
  };

  const systemCtx: SystemContext = {
    apiKeysStatus: cachedApiKeysStatus || undefined,
    ...(systemState || {}),
  };

  return {
    page: pageCtx,
    user: userCtx,
    system: systemCtx,
    currentPage: pathname,
    pageTitle: title,
    userRole: cachedUserRole,
    urlParams,
    userDisplayName: cachedUserDisplayName,
    apiKeysStatus: cachedApiKeysStatus || undefined,
  };
}

// 超时错误类型，name 标识为 'TimeoutError'，便于上层区分
export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

const REQUEST_TIMEOUT_MS = 30000;

/**
 * 发送聊天消息并以 SSE 流式接收回复。
 * @param messages 历史消息数组（不含 system 拼装）
 * @param onChunk  每次收到增量时回调，参数为当前累计全文
 * @param signal   可选外部 AbortSignal，用于用户主动中止
 */
export async function sendMessage(
  messages: ChatMessage[],
  onChunk: (content: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const context = await getCurrentContext();

  // 内部 AbortController：统一处理「外部中止」与「超时中止」
  const internalController = new AbortController();
  const timeoutId = setTimeout(() => {
    internalController.abort(new TimeoutError('响应超时'));
  }, REQUEST_TIMEOUT_MS);

  // 外部 signal 已中止则直接抛出；否则桥接到内部 controller
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      throw signal.reason instanceof Error
        ? signal.reason
        : new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', () => {
      internalController.abort(signal.reason);
    });
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/chat-proxy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      // P1-08: 通过 httpOnly cookie 鉴权(credentials: 'include' 携带 access_token)
      credentials: 'include',
      body: JSON.stringify({ messages, context }),
      signal: internalController.signal,
    });
  } catch (error) {
    clearTimeout(timeoutId);
    // 超时优先判定：超时也会引发 AbortError，但 reason 为 TimeoutError
    if (internalController.signal.reason instanceof TimeoutError) {
      throw new Error('响应超时（30秒），请检查网络或稍后重试');
    }
    // 用户主动中止：原样抛出，前端按 AbortError 处理（不提示）
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    // 网络层错误（DNS/离线/CORS 等）
    if (error instanceof TypeError && error.message.includes('fetch')) {
      throw new Error('网络连接异常，请检查网络后重试');
    }
    throw error;
  }

  if (!response.ok) {
    clearTimeout(timeoutId);
    if (response.status === 401 || response.status === 403) {
      throw new Error('服务暂时不可用，请稍后再试');
    }
    if (response.status === 429) {
      throw new Error('当前咨询人数较多，请稍后再试');
    }
    if (response.status === 503) {
      throw new Error('AI助手服务未配置，请在系统设置>API密钥中添加DeepSeek Key');
    }
    if (response.status >= 500) {
      throw new Error('AI助手服务暂时不可用，请稍后重试');
    }
    throw new Error('服务异常，请检查API配置');
  }

  const reader = response.body?.getReader();
  if (!reader) {
    clearTimeout(timeoutId);
    throw new Error('响应流异常');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let fullContent = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const data = trimmed.slice(6);
        if (data === '[DONE]') {
          if (fullContent) onChunk(fullContent);
          clearTimeout(timeoutId);
          return fullContent;
        }
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) throw new Error(parsed.error.message || 'AI服务异常');
          if (parsed.content) {
            fullContent += parsed.content;
            onChunk(fullContent);
          }
        } catch (e) {
          if (e instanceof Error && e.message !== 'AI服务异常') continue;
          throw e;
        }
      }
    }
  } catch (error) {
    clearTimeout(timeoutId);
    if (internalController.signal.reason instanceof TimeoutError) {
      throw new Error('响应超时（30秒），请检查网络或稍后重试');
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    if (error instanceof TypeError && error.message.includes('fetch')) {
      throw new Error('网络连接异常，请检查网络后重试');
    }
    throw error;
  }

  clearTimeout(timeoutId);
  if (fullContent) onChunk(fullContent);
  return fullContent;
}

export function abortRequest(): void {
  // no-op: we use request ID pattern
}

/** generateConversationTitle 超时上限（2026-08-22：补 AbortController，避免标题生成无限挂起） */
const TITLE_TIMEOUT_MS = 15000;

export async function generateConversationTitle(firstUserMessage: string): Promise<string> {
  // 15s 超时兜底：超时/网络异常均回退为截取用户消息前缀
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TITLE_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_BASE_URL}/chat-proxy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      // P1-08: 通过 httpOnly cookie 鉴权(credentials: 'include' 携带 access_token)
      credentials: 'include',
      body: JSON.stringify({
        messages: [
          { role: 'system', content: '你是一个对话标题生成器。根据用户消息生成简短标题（不超过15字）。只返回标题，无引号。' },
          { role: 'user', content: `生成标题：${firstUserMessage}` },
        ],
        context: {},
      }),
      signal: controller.signal,
    });
    if (!response.ok) return firstUserMessage.slice(0, 15);
    const reader = response.body?.getReader();
    if (!reader) return firstUserMessage.slice(0, 15);
    const decoder = new TextDecoder();
    let buf = '';
    let full = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const t = line.trim();
        if (!t || !t.startsWith('data: ')) continue;
        const d = t.slice(6);
        if (d === '[DONE]') return full.slice(0, 15) || firstUserMessage.slice(0, 15);
        try {
          const p = JSON.parse(d);
          if (p.content) full += p.content;
        } catch { continue; }
      }
    }
    return full.slice(0, 15) || firstUserMessage.slice(0, 15);
  } catch {
    return firstUserMessage.slice(0, 15);
  } finally {
    clearTimeout(timeoutId);
  }
}
