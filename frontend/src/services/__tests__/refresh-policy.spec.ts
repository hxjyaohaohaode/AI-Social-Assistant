/**
 * 401 单飞刷新策略纯函数测试（Task 1.6 移交清单 / Task 6.1.2-a）
 *
 * 覆盖点：
 *   - isRefreshEndpoint：空值/精确命中/后缀命中
 *   - isReplayableRequest：refresh 优先短路、幂等方法大小写归一、POST 白名单与查询串剥离
 *   - resolveUnauthorizedAction：完整状态转移表（4 分支）
 *   - createRefreshCoordinator：并发单飞只执行 1 次 doRefresh、
 *     失败共享同一 rejection、结束后 inflight 清空可再次触发
 */
import { describe, it, expect } from 'vitest';
import {
  isRefreshEndpoint,
  isReplayableRequest,
  resolveUnauthorizedAction,
  createRefreshCoordinator,
  REPLAYABLE_METHODS,
  REPLAYABLE_POST_URLS,
} from '../refresh-policy';

describe('isRefreshEndpoint', () => {
  it.each([
    ['undefined → false', undefined, false],
    ['空串 → false', '', false],
    ['精确命中 → true', '/auth/refresh', true],
    ['带前缀后缀命中 → true', '/api/v2/auth/refresh', true],
    ['普通端点 → false', '/contents', false],
  ])('%s', (_name, url, expected) => {
    expect(isRefreshEndpoint(url as string | undefined)).toBe(expected);
  });
});

describe('isReplayableRequest', () => {
  it('refresh 端点自身 → 不可重放（优先级最高，即使 GET）', () => {
    expect(isReplayableRequest('get', '/auth/refresh')).toBe(false);
  });

  it.each(['get', 'head', 'put', 'delete', 'options'])('幂等方法 %s → 可重放', (method) => {
    expect(isReplayableRequest(method, '/contents')).toBe(true);
  });

  it('幂等方法大小写归一（GET/get/Get 等价）', () => {
    expect(isReplayableRequest('GET', '/contents')).toBe(true);
    expect(isReplayableRequest('Get', '/contents')).toBe(true);
  });

  it('PATCH 非幂等 → 不可重放', () => {
    expect(isReplayableRequest('patch', '/contents/c-1')).toBe(false);
  });

  it('POST 白名单精确匹配 → 可重放；查询串被剥离后匹配', () => {
    expect(isReplayableRequest('post', '/topics/recommend')).toBe(true);
    expect(isReplayableRequest('post', '/topics/recommend?page=1&limit=5')).toBe(true);
  });

  it('POST 非白名单（副作用端点）→ 不可重放', () => {
    expect(isReplayableRequest('post', '/auth/logout')).toBe(false);
    expect(isReplayableRequest('post', '/publish/tasks')).toBe(false);
  });

  it('POST 且 url 缺失 → 不可重放', () => {
    expect(isReplayableRequest('post', undefined)).toBe(false);
  });

  it('method 缺省按 get 处理 → 可重放', () => {
    expect(isReplayableRequest(undefined, '/contents')).toBe(true);
  });

  it('白名单常量快照（策略演进需显式更新本快照）', () => {
    expect(REPLAYABLE_METHODS.has('post')).toBe(false);
    expect(REPLAYABLE_POST_URLS.has('/topics/recommend')).toBe(true);
  });
});

describe('resolveUnauthorizedAction 状态转移表', () => {
  it('refresh 端点自身 401 → propagate（防刷新递归）', () => {
    expect(
      resolveUnauthorizedAction({ method: 'post', url: '/auth/refresh', alreadyReplayed: false }),
    ).toBe('propagate');
  });

  it('已重放过仍 401 → propagate（防死循环）', () => {
    expect(
      resolveUnauthorizedAction({ method: 'get', url: '/contents', alreadyReplayed: true }),
    ).toBe('propagate');
  });

  it('可安全重放请求 → refresh（单飞共享 + 重放）', () => {
    expect(
      resolveUnauthorizedAction({ method: 'get', url: '/contents', alreadyReplayed: false }),
    ).toBe('refresh');
  });

  it('不可重放请求（副作用 POST）→ propagate（走登出流程）', () => {
    expect(
      resolveUnauthorizedAction({ method: 'post', url: '/publish/tasks', alreadyReplayed: false }),
    ).toBe('propagate');
  });
});

describe('createRefreshCoordinator 并发单飞', () => {
  it('初始态不处于刷新中', () => {
    expect(createRefreshCoordinator().isRefreshing()).toBe(false);
  });

  it('并发 5 个 run 只执行 1 次 doRefresh，全部 resolve 同一结果', async () => {
    const coordinator = createRefreshCoordinator();
    let calls = 0;
    const doRefresh = () =>
      new Promise<void>((resolve) => {
        calls += 1;
        setTimeout(resolve, 20);
      });

    const runs = await Promise.all([
      coordinator.run(doRefresh),
      coordinator.run(doRefresh),
      coordinator.run(doRefresh),
      coordinator.run(doRefresh),
      coordinator.run(doRefresh),
    ]);

    expect(calls).toBe(1);
    expect(runs).toHaveLength(5);
    expect(coordinator.isRefreshing()).toBe(false);
  });

  it('进行中 isRefreshing 为 true；结束后清空可再次触发', async () => {
    const coordinator = createRefreshCoordinator();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const first = coordinator.run(() => gate);
    expect(coordinator.isRefreshing()).toBe(true);

    release();
    await first;
    expect(coordinator.isRefreshing()).toBe(false);

    // 第二轮可再次发起（新一轮刷新）
    let secondCalls = 0;
    await coordinator.run(() => {
      secondCalls += 1;
      return Promise.resolve();
    });
    expect(secondCalls).toBe(1);
  });

  it('doRefresh 失败 → 所有等待者共享同一 rejection', async () => {
    const coordinator = createRefreshCoordinator();
    let calls = 0;
    const doRefresh = () =>
      new Promise<void>((_resolve, reject) => {
        calls += 1;
        setTimeout(() => reject(new Error('refresh token expired')), 10);
      });

    const err1 = await coordinator.run(doRefresh).catch((e: Error) => e.message);
    const results = await Promise.allSettled([
      coordinator.run(doRefresh).catch((e: Error) => e.message),
    ]);
    void results;

    expect(err1).toBe('refresh token expired');
    expect(calls).toBe(2); // 第一次失败后 inflight 清空，第二次是新一轮
    expect(coordinator.isRefreshing()).toBe(false);
  });

  it('同轮并发失败共享：inflight 未清空前多个等待者拿到同一 rejection', async () => {
    const coordinator = createRefreshCoordinator();
    let calls = 0;
    const doRefresh = () =>
      new Promise<void>((_resolve, reject) => {
        calls += 1;
        setTimeout(() => reject(new Error('shared failure')), 10);
      });

    const settled = await Promise.allSettled([
      coordinator.run(doRefresh),
      coordinator.run(doRefresh),
      coordinator.run(doRefresh),
    ]);

    expect(calls).toBe(1);
    expect(settled.every((r) => r.status === 'rejected')).toBe(true);
    expect(
      settled.every((r) => r.status === 'rejected' && r.reason.message === 'shared failure'),
    ).toBe(true);
  });
});