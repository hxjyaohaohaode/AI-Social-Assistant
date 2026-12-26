#!/usr/bin/env node
/**
 * 生产 dist + 后端联调 smoke 测试（spec deep-harden-fallback-matrix Task 1.5 / B-01）。
 *
 * 前置事实（与后端代码逐项核实，截至 2026-08-14）：
 *   - 全局前缀 /api（main.ts:167）；响应统一包装 { code, message, data }
 *   - POST /api/auth/login 请求体 { username, password }（LoginDto；bootstrap 超管
 *     username = email '@' 前缀，super-admin.bootstrap.ts:86）
 *   - 登录 200 + Set-Cookie access_token(Path=/)/refresh_token(Path=/api/auth)，
 *     响应体仅 { user } 不含 token 字符串（auth.controller.ts:103）
 *   - JWT 从 Bearer 头或 access_token cookie 提取（jwt.strategy.ts:79-82）
 *   - 未认证受保护端点真实 401；受保护样例：/auth/profile、/capabilities
 *
 * 步骤（任一失败退出码 1，全部通过退出码 0）：
 *   (a) GET dist / -> 200 且 HTML 含 #root；(b) 无 cookie GET /auth/profile -> 401；
 *   (c) 登录 -> 200 + Set-Cookie + 响应体零 token；(d) 带 cookie GET /auth/profile -> 200；
 *   (e) 带 cookie GET /capabilities -> 200
 *
 * 环境变量（均带默认值，与 CI smoke job 注入一致）：
 *   SMOKE_DIST_URL / SMOKE_API_URL / SMOKE_EMAIL / SMOKE_USERNAME / SMOKE_PASSWORD / SMOKE_TIMEOUT_MS
 */
const DIST_URL = (process.env.SMOKE_DIST_URL ?? 'http://127.0.0.1:4173').replace(/\/+$/, '');
const API_URL = (process.env.SMOKE_API_URL ?? 'http://127.0.0.1:3002/api').replace(/\/+$/, '');
const SMOKE_EMAIL = process.env.SMOKE_EMAIL ?? 'smoke-admin@example.com';
const SMOKE_USERNAME = process.env.SMOKE_USERNAME ?? SMOKE_EMAIL.split('@')[0];
const SMOKE_PASSWORD = process.env.SMOKE_PASSWORD ?? 'Smoke#Admin2026!Ci';
const FETCH_TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS ?? 10000);

let failedCount = 0;

function pass(message) {
  console.log(`[smoke] PASS ${message}`);
}

function fail(message) {
  failedCount += 1;
  console.error(`[smoke] FAIL ${message}`);
}

/** 失败诊断：响应体前 200 字符（压缩空白避免日志爆炸） */
function excerpt(text) {
  return String(text ?? '').replace(/\s+/g, ' ').slice(0, 200);
}

/** 网络层错误摘要（ECONNREFUSED 等），与业务状态码严格区分 */
function networkErrorSummary(error) {
  const causeCode = error?.cause?.code ?? error?.code;
  return `${causeCode ?? 'NETWORK_ERROR'}: ${error?.message ?? String(error)}`;
}

/** 统一请求：networkOk=false 表示网络层失败，绝不与业务 4xx 混淆 */
async function request(url, options = {}) {
  try {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    const body = await res.text().catch(() => '<unreadable body>');
    return { networkOk: true, res, body };
  } catch (error) {
    return { networkOk: false, error };
  }
}

/** 兼容 Node 18.14-（getSetCookie 不可用时降级单头解析） */
function getSetCookies(res) {
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie();
  }
  const raw = res.headers.get('set-cookie');
  return raw ? [raw] : [];
}

/** 业务成功判定：HTTP 200 且包装体 code === 0（TransformInterceptor 契约） */
function isBusinessOk(record) {
  if (record.res.status !== 200) return false;
  try {
    return JSON.parse(record.body).code === 0;
  } catch {
    return false;
  }
}

async function main() {
  console.log(`[smoke] dist url : ${DIST_URL}`);
  console.log(`[smoke] api url  : ${API_URL}`);
  console.log(`[smoke] login as: ${SMOKE_USERNAME} (from ${SMOKE_EMAIL})`);
  console.log('');

  // (a) dist 静态服务首页
  const stepA = await request(`${DIST_URL}/`);
  if (!stepA.networkOk) {
    fail(`(a) dist 服务网络错误: ${networkErrorSummary(stepA.error)} —— dist 服务未启动或 SMOKE_DIST_URL 错误`);
  } else if (stepA.res.status !== 200) {
    fail(`(a) dist 首页期望 200，实际 ${stepA.res.status}; body: ${excerpt(stepA.body)}`);
  } else if (!/id=["']root["']/.test(stepA.body)) {
    fail(`(a) dist 首页 200 但 HTML 缺少根元素 #root（产物异常）; body: ${excerpt(stepA.body)}`);
  } else {
    pass(`(a) dist 首页 200 且含根元素 #root（${stepA.body.length} bytes）`);
  }

  // (b) 未登录访问受保护 API，断言真实 401
  const stepB = await request(`${API_URL}/auth/profile`);
  if (!stepB.networkOk) {
    fail(`(b) 后端网络错误（区别于业务 401）: ${networkErrorSummary(stepB.error)} —— 后端未启动/端口错/SMOKE_API_URL 错`);
  } else if (stepB.res.status === 401) {
    pass(`(b) 未登录 GET /auth/profile 返回真实 401（baseURL 正确 + 认证生效）; body: ${excerpt(stepB.body)}`);
  } else {
    fail(`(b) 期望 401 实际 ${stepB.res.status}; body: ${excerpt(stepB.body)}`);
  }

  // (c) 超管登录：200 + Set-Cookie + 响应体零 token
  const stepC = await request(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: SMOKE_USERNAME, password: SMOKE_PASSWORD }),
  });
  let accessCookie = null;
  if (!stepC.networkOk) {
    fail(`(c) 登录请求网络错误: ${networkErrorSummary(stepC.error)}`);
  } else {
    const setCookies = getSetCookies(stepC.res);
    const accessCookieRaw = setCookies.find((cookie) => cookie.startsWith('access_token='));
    const refreshCookie = setCookies.find((cookie) => cookie.startsWith('refresh_token='));
    if (!refreshCookie || !/;\s*Path=\/api\/auth(?:;|$)/i.test(refreshCookie) || !/;\s*HttpOnly/i.test(refreshCookie)) {
      fail('(c) refresh_token 必须为 HttpOnly 且匹配 /api/auth/refresh 请求路径');
    }
    // 响应体不得出现 token 字段名（accessToken/access_token/...）或 JWT 头（eyJ）
    const bodyLeaksToken = /access_?token|refresh_?token|eyJ/.test(stepC.body);

    if (stepC.res.status !== 200) {
      fail(`(c) 登录期望 200 实际 ${stepC.res.status}; body: ${excerpt(stepC.body)}`);
    } else if (!accessCookieRaw) {
      fail('(c) 登录 200 但 Set-Cookie 缺少 access_token');
    } else if (bodyLeaksToken) {
      fail(`(c) 登录 200 但响应体疑似泄露 token 字符串; body: ${excerpt(stepC.body)}`);
    } else {
      accessCookie = accessCookieRaw.split(';')[0].trim();
      pass(`(c) 登录 200 + access_token Set-Cookie 颁发 + 响应体零 token 字符串; body: ${excerpt(stepC.body)}`);
    }
  }

  // (d) 带 cookie 访问 profile
  if (!accessCookie) {
    fail('(d) 跳过：步骤 (c) 未取得 access_token cookie');
  } else {
    const stepD = await request(`${API_URL}/auth/profile`, { headers: { cookie: accessCookie } });
    if (!stepD.networkOk) {
      fail(`(d) profile 请求网络错误: ${networkErrorSummary(stepD.error)}`);
    } else if (isBusinessOk(stepD)) {
      pass(`(d) 带 cookie GET /auth/profile 200（code=0）; body: ${excerpt(stepD.body)}`);
    } else {
      fail(`(d) 期望 200+code=0 实际 ${stepD.res.status}; body: ${excerpt(stepD.body)}`);
    }
  }

  // (e) 带 cookie 访问业务列表 API（capabilities）
  if (!accessCookie) {
    fail('(e) 跳过：步骤 (c) 未取得 access_token cookie');
  } else {
    const stepE = await request(`${API_URL}/capabilities`, { headers: { cookie: accessCookie } });
    if (!stepE.networkOk) {
      fail(`(e) capabilities 请求网络错误: ${networkErrorSummary(stepE.error)}`);
    } else if (isBusinessOk(stepE)) {
      pass(`(e) 带 cookie GET /capabilities 200（code=0）; body: ${excerpt(stepE.body)}`);
    } else {
      fail(`(e) 期望 200+code=0 实际 ${stepE.res.status}; body: ${excerpt(stepE.body)}`);
    }
  }

  console.log('');
  if (failedCount > 0) {
    console.error(`[smoke] 结论: FAIL（${failedCount} 处失败）`);
    process.exit(1);
  }
  console.log('[smoke] 结论: PASS（5/5 步骤通过：dist / 401 / 登录 / profile / capabilities）');
  process.exit(0);
}

main().catch((error) => {
  console.error(`[smoke] 未预期错误: ${error?.stack ?? error}`);
  process.exit(1);
});

