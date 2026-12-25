#!/usr/bin/env node
/**
 * 生产 dist 静态服务（spec deep-harden-fallback-matrix Task 1.5 / B-01 smoke 配套）。
 *
 * 设计意图：
 *   - 以零依赖（node:http/fs/path）静态服务前端生产构建产物 frontend/dist，
 *     替代 npx serve/http-server（避免 CI 每次拉包的网络与版本不确定性）
 *   - SPA fallback：非静态文件路径一律回 index.html，使 /login 等前端路由可直达
 *   - 仅绑定 127.0.0.1（smoke 与 CI 场景无需对外暴露）
 *
 * 用法：node serve-dist.mjs [distDir] [port]
 * 环境变量：DIST_DIR / DIST_PORT（命令行参数优先）
 *
 * 退出码：0 正常运行（Ctrl+C/SIGTERM 退出）；1 dist 目录缺失
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { request as httpRequest } from 'node:http';
import process from 'node:process';

const distDir = resolve(process.argv[2] ?? process.env.DIST_DIR ?? join('frontend', 'dist'));
const port = Number(process.argv[3] ?? process.env.DIST_PORT ?? 4173);
/** 后端反向代理目标（/api 与 /socket.io 走这里；UI 冒烟/UI 审计依赖） */
const BACKEND = process.env.BACKEND_ORIGIN ?? 'http://127.0.0.1:3002';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

if (!existsSync(distDir)) {
  console.error(`[serve-dist] dist 目录不存在: ${distDir}（先执行前端生产构建 npm run build）`);
  process.exit(1);
}

function sendFile(res, filePath) {
  const stream = createReadStream(filePath);
  stream.on('error', (err) => {
    console.error(`[serve-dist] 读取失败 ${filePath}: ${err.message}`);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('internal error');
  });
  res.writeHead(200, {
    'content-type': MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
  });
  stream.pipe(res);
}

/** 反向代理 /api 与 /socket.io 到后端（零依赖实现：透传方法/头/体，双向管道） */
function proxyToBackend(req, res) {
  const target = new URL(req.url, BACKEND);
  const upstream = httpRequest(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: target.pathname + target.search,
      headers: { ...req.headers, host: `${target.hostname}:${target.port}` },
    },
    (upRes) => {
      res.writeHead(upRes.statusCode ?? 502, upRes.headers);
      upRes.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ code: 502, message: `backend unreachable: ${err.message}` }));
  });
  req.pipe(upstream);
}

const server = createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
  } catch {
    pathname = '/';
  }
  // API 与 WebSocket 轮询回源后端（2026-08-23 新增，UI 审计/冒烟一体化）
  if (pathname === '/api' || pathname.startsWith('/api/') || pathname.startsWith('/socket.io')) {
    proxyToBackend(req, res);
    return;
  }
  const filePath = normalize(join(distDir, pathname));
  // 防路径穿越：解析后必须仍位于 distDir 内
  if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('forbidden');
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isFile()) {
    sendFile(res, filePath);
    return;
  }
  // SPA fallback：任何未知路径回 index.html，由前端路由接管
  sendFile(res, join(distDir, 'index.html'));
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[serve-dist] serving ${distDir} at http://127.0.0.1:${port} (SPA fallback -> index.html)`);
});
