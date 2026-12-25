// API 链路验证脚本
// 测试注册 → 登录 → 获取用户信息 → 核心业务接口
const http = require('http');

const BASE = 'http://localhost:3002/api';
let token = '';
let passCount = 0;
let failCount = 0;

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (data) headers['Content-Length'] = Buffer.byteLength(data);

    const req = http.request(`${BASE}${path}`, { method, headers }, (res) => {
      let chunks = '';
      res.on('data', (c) => chunks += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(chunks);
          resolve({ status: res.statusCode, body: json });
        } catch {
          resolve({ status: res.statusCode, body: chunks });
        }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function log(name, ok, detail) {
  if (ok) { passCount++; console.log(`  ✓ ${name}`); }
  else { failCount++; console.log(`  ✗ ${name} — ${detail}`); }
}

async function main() {
  console.log('=== API 链路验证 ===\n');

  // 1. 注册
  console.log('[1] 注册接口');
  const ts = Date.now();
  const regRes = await request('POST', '/auth/register', {
    username: `test_${ts}`,
    password: 'Test123456',
    email: `test_${ts}@test.com`,
    displayName: '测试用户',
  });
  log('POST /auth/register', regRes.status === 201 || regRes.body.code === 0, `status=${regRes.status}, code=${regRes.body.code}`);

  // 2. 登录
  console.log('[2] 登录接口');
  const loginRes = await request('POST', '/auth/login', {
    username: `test_${ts}`,
    password: 'Test123456',
  });
  token = loginRes.body.data?.tokens?.accessToken || loginRes.body.data?.accessToken || loginRes.body.data?.token || '';
  log('POST /auth/login', !!token, `status=${loginRes.status}, hasToken=${!!token}, dataKeys=${Object.keys(loginRes.body.data || {}).join(',')}`);

  if (!token) {
    console.log('\n无法获取 token，跳过后续测试');
    console.log(`\n=== 结果: ${passCount} 通过, ${failCount} 失败 ===`);
    process.exit(1);
  }

  // 3. 获取用户信息
  console.log('[3] 用户信息');
  const profileRes = await request('GET', '/auth/profile');
  log('GET /auth/profile', profileRes.status === 200, `status=${profileRes.status}`);

  // 4. 核心业务接口
  console.log('[4] 核心业务接口');
  const endpoints = [
    ['GET', '/content', '内容列表'],
    ['GET', '/ai/tasks', 'AI任务'],
    ['GET', '/matrix/accounts', '账号矩阵'],
    ['GET', '/dashboard/overview', '数据概览'],
    ['GET', '/collection/tasks', '采集任务'],
    ['GET', '/leads', '线索列表'],
    ['GET', '/settings/system', '系统设置'],
  ];

  for (const [method, path, name] of endpoints) {
    const res = await request(method, path);
    const ok = res.status === 200 || (res.body.code !== undefined && res.body.code !== 404);
    log(`${method} ${path} (${name})`, ok, `status=${res.status}, code=${res.body.code}`);
  }

  console.log(`\n=== 结果: ${passCount} 通过, ${failCount} 失败 ===`);
  process.exit(failCount > 0 ? 1 : 0);
}

main().catch((e) => { console.error('测试异常:', e); process.exit(1); });
