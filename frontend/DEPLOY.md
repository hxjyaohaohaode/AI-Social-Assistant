# 前端 Render 部署文档

> 本文档描述「顺势而为AI矩阵」前端在 Render 平台的部署流程。
> 信息时效：截至 2026-07-19，基于 Render 官方文档。

---

## 一、部署架构

```
┌─────────────────────────────────────────────────────────────┐
│                  Render 部署架构（前端）                       │
└─────────────────────────────────────────────────────────────┘

   用户浏览器
        │
        ▼ HTTPS
   ┌─────────────────────────────┐
   │  Render Static Site          │
   │  (CDN 全球加速)              │
   │                              │
   │  ┌─────────────────────┐    │
   │  │  dist/              │    │
   │  │   ├── index.html    │    │
   │  │   ├── *.js          │    │
   │  │   ├── *.css         │    │
   │  │   └── assets/       │    │
   │  └─────────────────────┘    │
   │                              │
   │  SPA Rewrite: /* → /index   │
   └────────────┬────────────────┘
                │
                ▼ HTTPS (CORS)
        ┌─────────────────────┐
        │  Render Web Service  │
        │  (NestJS Backend)    │
        │  端口: 3002           │
        └─────────────────────┘
```

---

## 二、部署前置条件

| 项目 | 要求 | 说明 |
|------|------|------|
| GitHub 仓库 | ✅ 必需 | 前端代码需推送到 GitHub，Render 通过 webhook 自动部署 |
| Node.js 版本 | ≥ 18.0.0 | 在 `package.json` 的 `engines` 字段中声明 |
| 后端服务 | ✅ 必需 | 后端 Render Web Service 必须先部署完成，记录其 URL（如 `https://shunshi-backend.onrender.com`）|
| 域名 | 可选 | Render 默认提供 `*.onrender.com` 子域名，也可绑定自定义域名 |

---

## 三、部署步骤

### 3.1 通过 Blueprint 部署（推荐）

1. 确保仓库根目录存在 `frontend/render.yaml`
2. 登录 Render Dashboard → New → Blueprint
3. 选择 GitHub 仓库，Render 会自动识别 `render.yaml` 并创建 Static Site
4. 在环境变量配置中填入：
   ```
   API_BASE_URL=https://shunshi-backend.onrender.com/api
   ```
5. 点击 Create Resources，等待首次部署完成（约 3-5 分钟）

### 3.2 手动创建 Static Site

1. Render Dashboard → New → Static Site
2. 配置：
   - **Build Command**: `npm install && npm run build`
   - **Publish Directory**: `./dist`
   - **Environment**: `Node 18`
3. 环境变量：
   - `API_BASE_URL` = `https://shunshi-backend.onrender.com/api`
4. Advanced → Routes：添加 SPA rewrite 规则
   - Source: `/*`
   - Destination: `/index.html`
   - Action: Rewrite

---

## 四、环境变量

| 变量名 | 必需 | 示例值 | 说明 |
|--------|------|--------|------|
| `API_BASE_URL` | ✅ | `https://shunshi-backend.onrender.com/api` | 后端 API 基础地址，构建期注入到 bundle |
| `NODE_ENV` | 自动 | `production` | Render 构建时自动设置 |
| `UMI_APP_ENV` | 可选 | `production` | 业务代码判断环境的辅助变量 |

### 4.1 环境变量注入原理

- **`UMI_APP_*` 前缀**：Umi 自动注入到 `process.env`，可在浏览器代码中直接访问
- **自定义变量（如 `API_BASE_URL`）**：需在 `.umirc.ts` 的 `define` 字段中显式声明，构建期替换为字面量
- 当前 `.umirc.ts` 已配置：
  ```typescript
  define: {
    'process.env.API_BASE_URL': JSON.stringify(apiBaseUrl),
  }
  ```

---

## 五、SPA 路由配置

Umi 默认使用 `BrowserRouter`，部署到静态托管服务时需配置 SPA rewrite 规则，否则刷新非根路径会出现 404。

### 5.1 Render Static Site 配置

在 Static Site 的 Routes 设置中添加：
- Source: `/*`
- Destination: `/index.html`
- Action: Rewrite

### 5.2 自建 Nginx 部署（备用）

使用仓库内的 `frontend/nginx.conf`：
```bash
# 构建产物拷贝到 nginx 静态目录
cp -r dist/* /usr/share/nginx/html/
# 启动 nginx（使用本仓库的 nginx.conf）
nginx -c /path/to/nginx.conf
```

---

## 六、CORS 跨域配置

前端域（如 `https://shunshi-frontend.onrender.com`）需要被后端允许。

在后端 Render Web Service 的环境变量中设置：
```
FRONTEND_URL=https://shunshi-frontend.onrender.com
```

后端 `main.ts` 中已配置 CORS 白名单：
```typescript
const frontendUrl = process.env.FRONTEND_URL;
app.enableCors({
  origin: isProduction && frontendUrl ? frontendUrl : true,
  credentials: true,
});
```

---

## 七、性能优化清单

| 优化项 | 实现位置 | 说明 |
|--------|---------|------|
| 路由级代码分割 | `.umirc.ts` 的 `routes` | Umi Max 默认按路由分块，无需额外配置 |
| 静态资源长缓存 | Render CDN 自动 | 文件名带 hash，可永久缓存 |
| Gzip 压缩 | Render CDN 自动 | 文本类资源压缩比 70%+ |
| 图片懒加载 | `src/utils/performance.ts` 的 `useLazyImage` | IntersectionObserver 实现 |
| 防抖节流 | `src/utils/performance.ts` | 统一的 `debounce` / `throttle` 工具 |
| 内存缓存 | `src/utils/performance.ts` 的 `MemoryCache` | LRU + TTL 缓存 |
| 网络感知 | `src/utils/performance.ts` 的 `useNetworkStatus` | 根据网络类型动态调整资源质量 |
| Web Vitals 监控 | `src/utils/performance-monitor.ts` | 自动上报 LCP/FID/CLS/FCP/TTFB/INP |

---

## 八、常见问题排查

### Q1：部署后刷新页面 404
**原因**：未配置 SPA rewrite 规则
**解决**：在 Render Static Site 的 Routes 中添加 `/* → /index.html` rewrite

### Q2：API 请求跨域被拦截
**原因**：后端 CORS 未允许前端域名
**解决**：在后端 Render Web Service 设置 `FRONTEND_URL` 环境变量

### Q3：构建时 `process.env.API_BASE_URL` 未定义
**原因**：Umi 仅自动注入 `UMI_APP_*` 前缀变量
**解决**：已在 `.umirc.ts` 的 `define` 字段中显式声明，并设置默认值 `/api`

### Q4：构建产物体积超限
**原因**：单 chunk 过大
**解决**：
1. 运行 `npm run analyze` 查看体积分布
2. 将大型依赖（echarts / three）改为按需导入或动态导入
3. 检查 `.bundle-analyzer.js` 中的 `budgets` 阈值

### Q5：Lighthouse 性能分 < 90
**排查步骤**：
1. 运行 `npm run lighthouse`（如已配置）
2. 检查 LCP / FID / CLS 三大指标
3. 参考 `PERFORMANCE.md` 优化指南
4. 重点排查：
   - 首屏 JS 体积（应 ≤ 200KB gzip）
   - 图片体积（应使用 WebP/AVIF 格式）
   - 字体加载（应使用 `font-display: swap`）

### Q6：Render 免费方案 15 分钟休眠
**现象**：首次访问响应慢（冷启动 30-50 秒）
**解决**：
- 免费方案无法避免，建议升级到 Starter（$7/月）
- 或使用外部监控服务（如 UptimeRobot）每 10 分钟 ping 一次

---

## 九、回滚流程

### 9.1 自动回滚（推荐）

Render 会保留最近 10 次部署记录，可在 Dashboard → Deploys 中点击任意历史部署的 `Rollback to this deploy`。

### 9.2 手动回滚

```bash
# 1. 查看最近的 git 提交
git log --oneline -10

# 2. 回滚到指定 commit
git revert <commit-hash>

# 3. 推送触发自动部署
git push origin main
```

---

## 十、部署验证清单

部署完成后，请逐项验证：

- [ ] 访问 `https://<your-frontend>.onrender.com/` 能正常加载
- [ ] 访问 `https://<your-frontend>.onrender.com/dashboard` 刷新不 404
- [ ] 登录功能正常（API 请求成功，未跨域）
- [ ] 侧边栏菜单渲染正常，所有路由可点击进入
- [ ] 系统助手对话框可打开
- [ ] Lighthouse 性能审计 ≥ 90 分
- [ ] 控制台无红色错误

---

## 十一、参考文档

- [Render Static Sites 官方文档](https://render.com/docs/static-sites)
- [Render Blueprint Spec](https://render.com/docs/blueprint-spec)
- [Umi Max 部署文档](https://umijs.org/docs/max/deploy)
- [Web Vitals 官方指南](https://web.dev/vitals/)
