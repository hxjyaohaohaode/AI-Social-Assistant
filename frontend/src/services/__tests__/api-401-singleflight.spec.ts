/**
 * api.ts 401 响应拦截器集成测试（Wave 8 复审 Task 7.1.2 补测）
 *
 * 与 refresh-policy.spec.ts 的分工：
 *   - refresh-policy.spec.ts：纯函数/协调器层单测（决策表 + coordinator 并发 5→1）
 *   - 本文件：挂载真实 services/api.ts 的 axios 实例与响应拦截器，用自定义 adapter
 *     模拟网络层，验证端到端链路——并发 5 个业务请求同时 401 → /auth/refresh
 *     恰好调用 1 次（单飞共享）→ 5 个原请求全部重放成功
 *
 * 关键实现说明：
 *   1. vi.resetModules() + 动态 import：每个用例获得全新的模块级 refreshCoordinator，
 *      避免用例间 inflight 状态串扰
 *   2. api 实例与全局 axios 的 defaults.adapter 同时指向同一 mock：
 *      api.ts 的 triggerRefresh 用裸 axios 发 /auth/refresh（不经过 api 实例拦截器，
 *      防递归刷新），因此两层 adapter 都必须被接管
 *   3. adapter 抛 AxiosError(401)：axios 1.x 对 Error 实例原样透传给响应拦截器
 */
import { describe, it, expect, vi } from 'vitest';
import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

/** api.ts 内部挂在重放请求 config 上的标记字段（见 services/api.ts ReplayedRequestConfig） */
type ReplayedFlag = { __authReplayed?: boolean };

function okResponse(config: InternalAxiosRequestConfig): AxiosResponse {
  return {
    data: { code: 0, message: 'ok', data: { ok: true } },
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  };
}

function unauthorizedError(config: InternalAxiosRequestConfig): AxiosError {
  const response: AxiosResponse = {
    data: { message: 'unauthorized' },
    status: 401,
    statusText: 'Unauthorized',
    headers: {},
    config,
  };
  return new AxiosError(
    'Request failed with status code 401',
    AxiosError.ERR_BAD_REQUEST,
    config,
    undefined,
    response,
  );
}

describe('api.ts 401 拦截器：单飞刷新 + 原请求重放（端到端）', () => {
  it('并发 5 个 401 请求 → /auth/refresh 恰好调用 1 次 → 5 个原请求全部重放成功', async () => {
    vi.resetModules();
    const { default: api } = await import('../api');

    let refreshCalls = 0;
    const firstRoundUrls: string[] = [];
    const replayedUrls: string[] = [];

    const adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
      const url = config.url ?? '';
      // triggerRefresh 经全局 axios 发 `${API_BASE_URL}/auth/refresh`（完整相对 URL），
      // api 实例业务请求 url 为不含 baseURL 的路径——统一按后缀判定 refresh 端点
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        // 延迟确保 5 个业务请求的 401 都在刷新完成前进入拦截器（共享同一 inflight）
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 30);
        });
        return okResponse(config);
      }
      const replayed = Boolean((config as unknown as ReplayedFlag).__authReplayed);
      if (replayed) {
        replayedUrls.push(url);
        return okResponse(config);
      }
      firstRoundUrls.push(url);
      throw unauthorizedError(config);
    };

    api.defaults.adapter = adapter;
    axios.defaults.adapter = adapter;

    const targets = ['/contents', '/topics', '/analytics/overview', '/notifications', '/matrix/accounts'];
    // 拦截器 onFulfilled 返回 response.data，运行时结果是 ApiResponse 而非 AxiosResponse
    const results = (await Promise.all(targets.map((url) => api.get(url)))) as unknown as Array<{
      code: number;
    }>;

    expect(refreshCalls).toBe(1);
    expect(firstRoundUrls).toHaveLength(5);
    expect(firstRoundUrls.sort()).toEqual([...targets].sort());
    expect(replayedUrls).toHaveLength(5);
    expect(replayedUrls.sort()).toEqual([...targets].sort());
    expect(results).toHaveLength(5);
    expect(results.every((r) => r.code === 0)).toBe(true);
  });
});
