// 压力测试脚本
// 对核心接口做并发压力测试，验证系统在高并发下的稳定性
// 指标：成功率、平均响应时间、P95/P99、最大响应时间、QPS
const http = require('http');

const BASE = 'http://localhost:3002';
const API = '/api';
let token = '';
// 保存注册用户的凭据，用于登录压测场景（用正确凭据压测登录接口）
let stressUsername = '';
let stressPassword = 'Test123456';

function request(method, path, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    const start = Date.now();
    const req = http.request(`${BASE}${API}${path}`, { method, headers }, (res) => {
      let chunks = '';
      res.on('data', (c) => chunks += c);
      res.on('end', () => {
        const elapsed = Date.now() - start;
        let json = null;
        try { json = JSON.parse(chunks); } catch { /* 非JSON */ }
        resolve({ status: res.statusCode, elapsed, body: json, raw: chunks });
      });
    });
    req.on('error', (e) => {
      resolve({ status: 0, elapsed: Date.now() - start, error: e.message });
    });
    if (data) req.write(data);
    req.end();
  });
}

function percentile(sortedArr, p) {
  if (sortedArr.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sortedArr.length) - 1;
  return sortedArr[Math.max(0, Math.min(idx, sortedArr.length - 1))];
}

async function login() {
  const ts = Date.now();
  stressUsername = `stress_${ts}`;
  await request('POST', '/auth/register', {
    username: stressUsername, password: stressPassword, email: `${stressUsername}@test.com`, displayName: '压测用户',
  });
  const loginRes = await request('POST', '/auth/login', { username: stressUsername, password: stressPassword });
  token = loginRes.body?.data?.tokens?.accessToken || loginRes.body?.data?.accessToken || '';
  if (!token) {
    console.error('登录失败，无法继续压测');
    process.exit(1);
  }
  console.log(`登录成功，token 前16位: ${token.substring(0, 16)}...`);
  console.log(`注册用户: ${stressUsername}\n`);
}

// 并发压测单个端点
async function stressEndpoint(label, method, path, concurrency, totalRequests, body) {
  console.log(`[${label}] 并发=${concurrency} 总请求=${totalRequests}`);
  const results = [];
  const errors = [];
  let sent = 0;
  let startTime = Date.now();

  // 并发池
  const pool = [];
  for (let i = 0; i < concurrency; i++) {
    pool.push((async () => {
      while (sent < totalRequests) {
        const idx = sent++;
        const res = await request(method, path, body);
        results.push(res);
        if (res.status === 0 || res.status >= 500) {
          errors.push({ idx, status: res.status, error: res.error || res.raw?.substring(0, 100) });
        }
      }
    })());
  }
  await Promise.all(pool);
  const totalTime = Date.now() - startTime;

  const successCount = results.filter(r => r.status >= 200 && r.status < 300).length;
  const clientErrorCount = results.filter(r => r.status >= 400 && r.status < 500).length;
  const serverErrorCount = results.filter(r => r.status >= 500 || r.status === 0).length;
  // 状态码分布：帮助区分 401(认证失败)、429(限流)、500(服务错误) 等
  const statusDist = {};
  for (const r of results) {
    const key = r.status === 0 ? 'ERR' : String(r.status);
    statusDist[key] = (statusDist[key] || 0) + 1;
  }
  const latencies = results.map(r => r.elapsed).sort((a, b) => a - b);

  const avg = latencies.reduce((s, v) => s + v, 0) / latencies.length;
  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const p99 = percentile(latencies, 99);
  const max = latencies[latencies.length - 1];
  const min = latencies[0];
  const qps = (results.length / totalTime * 1000).toFixed(1);

  console.log(`  耗时: ${totalTime}ms | QPS: ${qps}`);
  console.log(`  成功: ${successCount}/${results.length} (${(successCount/results.length*100).toFixed(1)}%)`);
  console.log(`  客户端错误(4xx): ${clientErrorCount} | 服务端错误(5xx/0): ${serverErrorCount}`);
  console.log(`  状态码分布: ${JSON.stringify(statusDist)}`);
  console.log(`  延迟: min=${min}ms avg=${avg.toFixed(0)}ms p50=${p50}ms p95=${p95}ms p99=${p99}ms max=${max}ms`);
  if (errors.length > 0) {
    console.log(`  错误样本(前3个): ${JSON.stringify(errors.slice(0, 3))}`);
  }
  console.log('');
  return { label, successCount, total: results.length, avg, p95, p99, qps: parseFloat(qps), errors: errors.length };
}

async function main() {
  console.log('=== 压力测试 ===\n');
  await login();
  console.log('调试: stressUsername=' + stressUsername + ', stressPassword=' + stressPassword + '\n');

  const scenarios = [
    // [标签, 方法, 路径, 并发数, 总请求数, 请求体]
    // 登录接口有 POST 限流（10s 内 200 请求/IP），用低并发避免触发限流
    ['登录认证', 'POST', '/auth/login', 5, 50, { username: stressUsername, password: stressPassword }],
    ['用户信息', 'GET', '/auth/profile', 20, 200, null],
    ['内容列表', 'GET', '/content?page=1&pageSize=10', 30, 300, null],
    ['账号矩阵', 'GET', '/matrix/accounts', 30, 300, null],
    ['数据概览', 'GET', '/dashboard/overview', 20, 200, null],
    ['采集任务', 'GET', '/collection/tasks', 20, 200, null],
    ['系统设置', 'GET', '/settings/system', 20, 200, null],
  ];

  const summary = [];
  for (const [label, method, path, conc, total, body] of scenarios) {
    const r = await stressEndpoint(label, method, path, conc, total, body);
    summary.push(r);
  }

  console.log('=== 压测汇总 ===');
  console.log('端点'.padEnd(16) + '成功率'.padEnd(12) + '平均(ms)'.padEnd(12) + 'P95(ms)'.padEnd(12) + 'P99(ms)'.padEnd(12) + 'QPS');
  for (const s of summary) {
    const rate = `${(s.successCount/s.total*100).toFixed(1)}%`;
    console.log(
      s.label.padEnd(16) +
      rate.padEnd(12) +
      s.avg.toFixed(0).padEnd(12) +
      String(s.p95).padEnd(12) +
      String(s.p99).padEnd(12) +
      s.qps
    );
  }

  // 判定标准
  console.log('\n=== 判定 ===');
  const allPass = summary.every(s => s.successCount / s.total >= 0.99 && s.p95 < 1000);
  if (allPass) {
    console.log('✓ 全部端点成功率 ≥ 99%，P95 < 1000ms，压测通过');
    process.exit(0);
  } else {
    const fails = summary.filter(s => s.successCount / s.total < 0.99 || s.p95 >= 1000);
    for (const f of fails) {
      if (f.successCount / f.total < 0.99) console.log(`✗ ${f.label}: 成功率 ${(f.successCount/f.total*100).toFixed(1)}% < 99%`);
      if (f.p95 >= 1000) console.log(`✗ ${f.label}: P95 ${f.p95}ms >= 1000ms`);
    }
    process.exit(1);
  }
}

main().catch((e) => { console.error('压测异常:', e); process.exit(1); });
