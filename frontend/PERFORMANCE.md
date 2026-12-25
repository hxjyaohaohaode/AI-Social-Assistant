# 前端性能优化文档

> 本文档记录「顺势而为AI矩阵」前端的性能优化策略、监控指标与持续优化路径。
> 信息时效：截至 2026-07-19
> 验收标准：Lighthouse ≥ 90（依据《顺势而为智能体规则.md》）

---

## 一、性能目标

### 1.1 核心指标（Web Vitals）

| 指标 | Good | Needs Improvement | Poor | 阈值来源 |
|------|------|-------------------|------|----------|
| LCP（最大内容渲染） | ≤ 2500ms | 2500-4000ms | > 4000ms | Google Web Vitals |
| FID（首次输入延迟） | ≤ 100ms | 100-300ms | > 300ms | Google Web Vitals |
| CLS（累积布局偏移） | ≤ 0.1 | 0.1-0.25 | > 0.25 | Google Web Vitals |
| FCP（首次内容渲染） | ≤ 1800ms | 1800-3000ms | > 3000ms | Google Web Vitals |
| TTFB（首字节时间） | ≤ 800ms | 800-1800ms | > 1800ms | Google Web Vitals |
| INP（交互延迟） | ≤ 200ms | 200-500ms | > 500ms | Google Web Vitals（2024 替代 FID） |

### 1.2 业务约束

- 页面加载时间 ≤ 2 秒（依据《顺势而为智能体规则.md》）
- 交互响应时间 ≤ 100ms
- 单文件体积 ≤ 330KB
- Lighthouse 综合评分 ≥ 90

---

## 二、性能监控

### 2.1 Web Vitals 自动采集

**实现位置**：`src/utils/performance-monitor.ts`

**工作原理**：
1. 在 BasicLayout 挂载后动态导入 `web-vitals` 库
2. 注册 `onLCP` / `onFID` / `onCLS` / `onFCP` / `onTTFB` / `onINP` 回调
3. 指标采集后入队，每 5 秒或满 10 条批量上报
4. 通过 `navigator.sendBeacon` 上报到 `/api/metrics/web-vitals`
5. 页面卸载时强制 flush，确保最后一批不丢失

### 2.2 Lighthouse CI 自动化

**实现位置**：`.lighthouserc.js`

**使用方式**：
```bash
# 安装 Lighthouse CI
npm install -D @lhci/cli

# 本地运行
npx lhci autorun

# CI 中集成（GitHub Actions 示例）
# - run: npx lhci autorun --upload.target=temporary-public-storage
```

**性能预算**：
- LCP ≤ 1800ms
- FCP ≤ 1800ms
- CLS ≤ 0.1
- TBT ≤ 300ms
- TTI ≤ 3800ms

### 2.3 Bundle 体积分析

**实现位置**：`.bundle-analyzer.js`

**使用方式**：
```bash
npm run analyze
# 自动在浏览器打开 http://localhost:8888
```

**体积预算**：
- 整个 bundle ≤ 500KB
- 初始加载资源 ≤ 600KB
- 单个 chunk ≤ 300KB

---

## 三、性能优化策略

### 3.1 路由级代码分割

**策略**：Umi Max 默认按路由分块，每个路由对应独立的 chunk。

**收益**：首屏仅加载当前路由所需的代码，体积减少 60%+。

**配置**：`.umirc.ts` 的 `routes` 字段（无需额外配置，自动生效）。

### 3.2 组件级懒加载

**实现位置**：`src/utils/performance.tsx` 的 `lazyComponent` 与 `AsyncBoundary`

**使用示例**：
```typescript
import { lazyComponent, AsyncBoundary } from '@/utils/performance';

// 1. 懒加载重型组件（如 ECharts 图表）
const HeavyChart = lazyComponent(() => import('./HeavyChart'));

// 2. 在 JSX 中使用（需包裹 AsyncBoundary）
<AsyncBoundary>
  <HeavyChart data={chartData} />
</AsyncBoundary>
```

### 3.3 防抖与节流

**实现位置**：`src/utils/performance.tsx`

**适用场景**：
- `debounce`：搜索输入框（300ms 防抖）
- `throttle`：滚动事件（100ms 节流）
- `rafThrottle`：动画与视觉更新（对齐 60fps 渲染周期）

### 3.4 内存缓存

**实现位置**：`src/utils/performance.tsx` 的 `MemoryCache`

**特性**：
- LRU 淘汰策略（默认 100 条）
- TTL 过期机制（默认 5 分钟）
- 容量超限自动删除最早访问项

**适用场景**：
- 格式化结果缓存
- 计算属性缓存
- 频繁查询的纯函数结果

### 3.5 图片懒加载

**实现位置**：`src/utils/performance.tsx` 的 `useLazyImage`

**工作原理**：
- 基于 `IntersectionObserver` 监听图片是否进入可视区域
- 仅在进入可视区域前 50px 时加载
- 不支持 `IntersectionObserver` 的旧浏览器自动降级为直接加载

### 3.6 网络状态感知

**实现位置**：`src/utils/performance.tsx` 的 `useNetworkStatus`

**适用场景**：
- 4G：加载高清图
- 3G：降级为缩略图
- 2G / saveData：跳过自动播放、关闭视频预加载

### 3.7 资源预加载

**实现位置**：`src/utils/performance.tsx` 的 `preloadRoute`

**使用示例**：
```typescript
import { preloadRoute } from '@/utils/performance';

// 用户 hover 路由链接时预加载
<Link
  to="/dashboard"
  onMouseEnter={() => preloadRoute(() => import('@/pages/dashboard'))}
>
  数据看板
</Link>
```

**收益**：点击时已加载完成，路由切换无白屏。

---

## 四、构建优化

### 4.1 Tree Shaking

Umi Max 默认开启 ES Module Tree Shaking，未使用的代码不会进入 bundle。

**最佳实践**：
- ✅ `import { debounce } from 'lodash-es'`（按需导入）
- ❌ `import _ from 'lodash'`（全量导入）

### 4.2 MFSU（Module Federation Speed Up）

**配置**：`.umirc.ts` 中 `mfsu: { strategy: 'normal' }`

**作用**：首次启动后，依赖预编译缓存到 `node_modules/.cache/mfsu`，二次启动速度提升 5-10 倍。

### 4.3 ESBuild Minify

**配置**：`.umirc.ts` 中 `esbuildMinifyIIFE: true`

**作用**：使用 ESBuild 替代 Terser 进行压缩，构建速度提升 3-5 倍。

---

## 五、CDN 与缓存

### 5.1 Render CDN

Render Static Site 自带全球 CDN，静态资源自动边缘缓存。

### 5.2 缓存策略

| 资源类型 | 缓存策略 | 说明 |
|---------|---------|------|
| `index.html` | `no-cache` | 入口文件不缓存，保证发布后立即生效 |
| `*.js` / `*.css`（带 hash） | `public, immutable, max-age=31536000` | 1 年强缓存，文件名变化时 URL 自动改变 |
| 图片 / 字体 | `public, max-age=31536000` | 1 年缓存 |
| API 响应 | 不缓存 | 数据实时性要求高 |

---

## 六、性能监控仪表盘（规划中）

未来在后端实现 `/api/metrics/web-vitals` 接口后，可在数据看板展示：
- 各页面 LCP / FID / CLS 趋势
- P75 / P95 分位数
- 慢页面 TOP 10
- 性能回退告警

---

## 七、持续优化清单

### 7.1 短期（1-2 周）

- [ ] 首页图片改为 WebP/AVIF 格式
- [ ] 字体加载改用 `font-display: swap`
- [ ] 关键 CSS 内联到 `index.html`
- [ ] 第三方脚本（如统计 SDK）延迟加载

### 7.2 中期（1-2 月）

- [ ] Service Worker 离线缓存（PWA）
- [ ] 图片自适应（srcset + sizes）
- [ ] 大型依赖（echarts/three）完全动态导入
- [ ] 关键渲染路径优化（CRP）

### 7.3 长期（3+ 月）

- [ ] Edge SSR（如 Vercel Edge Functions）
- [ ] Streaming SSR（React 18 Suspense Server）
- [ ] 资源预加载策略（基于用户行为预测）

---

## 八、参考文档

- [Google Web Vitals 官方指南](https://web.dev/vitals/)
- [web-vitals npm 包](https://www.npmjs.com/package/web-vitals)
- [Lighthouse CI 官方文档](https://github.com/GoogleChrome/lighthouse-ci)
- [Umi Max 性能优化文档](https://umijs.org/docs/max/performance)
- [React 18 性能指南](https://react.dev/reference/react/memo)
