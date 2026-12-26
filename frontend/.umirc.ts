/**
* Umi 配置 - V5 精简版（重构 + 智能素材库新增 + Render 部署适配 + 性能优化）
*
* 设计意图：
*   1. 从 80+ 路由激进精简到 ~36 路由，聚焦核心业务闭环
*   2. 4 组菜单合并：数据看板 5 合 1 / AI 创作台 4 合 1 / 客户中心 5 合 1 / 集成中心 4 合 1
*   3. 新增「智能素材库」一级分组（6 个页面），承载 AI 语义化素材管理能力
*   4. 色值与 src/theme/tokens.ts 的 antdToken 保持一致
*   5. 生产环境通过 define 注入 API_BASE_URL，禁用 proxy，启用 publicPath
*   6. 性能优化（任务1+3）：
*      - 路由级 lazy 字段标注加载意图（Umi 4 默认按页拆包，无需全局开关）
*      - 全局 loading UI 通过 src/loading.tsx 约定实现（Umi 4 官方约定）
*      - 首屏页面（login/dashboard）标注 lazy: false 表达同步加载意图
*      - chainWebpack 代码分割：vendors/antd/react 三组拆分
*
* 重构日期：2026-07-19
* 性能优化日期：2026-07-20
* P0-01 修复日期：2026-07-30（移除顶层非法 lazy/loading 键，改为路由级声明）
* 路由验证：与 menuData.ts 交叉一致性已确认
* 信息时效：截至 2026-07-30
*/
import { defineConfig } from '@umijs/max';
// 主题令牌单一事实源：功能色两档（文字深色档 / 底边框浅色档）定义见 src/theme/tokens.ts
// 禁止在此处硬编码色值（全局缺陷清剿任务 1：消除 .umirc.ts 与 tokens.ts 功能色双源漂移）
import { antdThemeToken } from './src/theme/tokens';

// 是否生产环境（用于条件配置：proxy 仅在 dev 生效，build 时自动忽略）
const isProduction: boolean = process.env.NODE_ENV === 'production';

// API baseURL：生产环境从构建期注入，开发环境走 '/api' 代理
const apiBaseUrl: string = process.env.API_BASE_URL || '/api';

/**
 * chainWebpack 代码分割策略（任务3.2）
 *
 * 设计依据：
 *   - Webpack splitChunks 官方文档（https://webpack.js.org/plugins/split-chunks-plugin/）
 *   - Umi Max v4 chainWebpack 配置约定：config 是 webpack-5-chain 的 Config 实例
 *     来源：node_modules/@umijs/bundler-webpack/dist/types.d.ts:6,52-57
 *     来源：node_modules/@umijs/bundler-webpack/compiled/webpack-5-chain/types/index.d.ts:430-434
 *       (splitChunks: TypedChainedMap & (value) => this)
 *
 * 关键修复（P0-01 验证阻塞修复，2026-07-30）：
 *   原实现 `config.optimization.splitChunks = {...}` 直接赋值会覆盖 webpack-5-chain
 *   的 TypedChainedMap 实例，导致后续 `.entries()` 调用报
 *   `TypeError: this.splitChunks.entries is not a function`。
 *   正确写法是使用链式调用 `config.optimization.splitChunks({...})`。
 *   来源：https://github.com/umijs/umi/issues/13094 (Umi 4 官方示例)
 *
 * 策略：
 *   1. vendors：所有 node_modules 通用依赖（priority 10）
 *   2. antd：Ant Design 5 单独拆分，避免 antd 体积膨胀影响 vendors（priority 20）
 *   3. react：React 核心库单独拆分，长期缓存友好（priority 30）
 *   4. maxSize 244KB：与 HTTP/2 单一连接多路复用最佳实践对齐
 */

export default defineConfig({
  title: '顺势而为AI矩阵',
  mfsu: { strategy: 'normal' },
  esbuildMinifyIIFE: true,
  antd: {
    // 依据《界面设计规范.md》第二章：禁止纯硬色，使用灰度调和色
    // 色值统一引用 src/theme/tokens.ts 的 antdThemeToken（含功能色两档：文字深色档 / 底边框浅色档）
    token: antdThemeToken,
  },
  // layout 插件已禁用 — 使用 src/layouts/index.tsx (BasicLayout) 作为全局布局
  // 认证守卫由 app.tsx 的 onRouteChange 处理，不依赖 ProLayout 的 loginPage
  analytics: false,
  access: {},
  initialState: {},
  model: { extraModels: [] },
  npmClient: 'npm',
  // Umi history 使用的 query-string 仍以 CommonJS 方式调用 ESM 默认导出。
  alias: {
    'decode-uri-component$': require.resolve('./scripts/decode-uri-component.cjs'),
    'decode-uri-component-esm$': require.resolve('decode-uri-component'),
  },
  // 生产构建的静态资源公共路径（Render Static Site 部署在根路径下，使用 '/'）
  publicPath: isProduction ? '/' : '/',
  // 自定义环境变量注入：Umi 仅自动注入 UMI_APP_* 前缀变量，自定义变量需通过 define 显式声明
  // B-01 教训（2026-08-14）：Umi define 对配置值自行执行 JSON.stringify 序列化，此处必须直传原始字符串，
  // 禁止手动 stringify —— 否则双重序列化，产物中 baseURL 值带引号（'"/api"'），全部接口走错路径。
  // 证据：node_modules/@umijs/bundler-webpack/dist/config/definePlugin.js resolveDefine():
  //   define[key] = JSON.stringify(userConfig.define[key])  — 框架负责序列化，仅此一次
  define: {
    'process.env.API_BASE_URL': apiBaseUrl,
  },
  // 开发环境代理：Umi 在 build 时会自动忽略此配置，但显式条件化更安全
  proxy: isProduction
    ? {}
    : {
      '/api/chat-proxy': {
        target: 'http://localhost:3002',
        changeOrigin: true,
        timeout: 180000,
        proxyTimeout: 180000,
      },
      '/api': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
    },
  // ── 路由级懒加载 ──
  // 说明：Umi Max v4 不支持顶层 lazy / loading 配置（非法键，会被忽略或告警）。
  //   - Umi 4 默认按页拆包（React.lazy），无需全局 lazy: true 开关。
  //   - 全局 loading UI 通过 src/loading.tsx 约定实现（Umi 4 官方约定）。
  //   - 每个路由项显式声明 lazy: true / lazy: false 表达加载意图（首屏关键路径 lazy: false）。
  // 来源：
  //   - https://umijs.org/docs/api/config （官方 config 文档无 lazy/loading 顶层条目）
  //   - https://umijs.org/docs/guides/routes （Umi 4 默认按页拆包）
  //   - https://github.com/umijs/umi/issues/12184#issuecomment-1986183933 （route.loading 字符串标识符）
  //   - node_modules/@umijs/preset-umi/dist/features/configPlugins/schema.js (顶层 schema 无 lazy/loading)
  // ── 任务3.2：Bundle 代码分割 ──
  // 注：config 类型由 Umi 自动推断为 webpack-5-chain 的 Config（非原生 webpack Configuration）
  // 通过链式调用 config.optimization.splitChunks({...}) 配置代码分割
  //   - 来源：https://github.com/umijs/umi/issues/13094 (Umi 4 官方示例)
  //   - 类型签名：node_modules/@umijs/bundler-webpack/compiled/webpack-5-chain/types/index.d.ts:430-434
  chainWebpack(config) {
    // Umi 的目录别名会绕过 v7 package.exports，导致 react-router/dom 无法解析。
    config.resolve.alias.delete('react-router');
    config.resolve.alias.delete('react-router-dom');
    config.optimization.splitChunks({
      chunks: 'all',
      minSize: 30000,
      maxSize: 244000,
      cacheGroups: {
        vendors: {
          name: 'vendors',
          test: /[\\/]node_modules[\\/]/,
          priority: 10,
        },
        antd: {
          name: 'antd',
          test: /[\\/]node_modules[\\/](antd|@ant-design|rc-)[\\/]/,
          priority: 20,
        },
        react: {
          name: 'react',
          test: /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
          priority: 30,
        },
      },
    });
  },
  routes: [
    // ───────── 登录与根重定向 ─────────
    // 登录页：首屏关键路径，lazy: false 表达同步加载意图
    // 注：Umi 4 默认按页拆包，lazy 字段为意图标注，实际行为由 React.lazy 包装决定
    // P1-08: /login 不声明 access(公开路由,未登录可访问)
    { path: '/login', component: './login', layout: false, lazy: false },
    // 根重定向:无需 access(redirect 不渲染组件,由 /dashboard 的 access 守卫)
    { path: '/', redirect: '/dashboard' },

    // ───────── 1. 数据看板（5合1：工作台/概览/闭环/周报/月报） ─────────
    // 菜单只显示一个「数据看板」入口，内部通过 Tab 切换（组件层实现）
    // 子路由保留所有原路径，确保无死链；通过 hideInMenu 隐藏
    // dashboard 主入口：首屏关键路径，lazy: false 表达同步加载意图
    // P1-08: 数据看板需 analyst 及以上权限(canAnalyze)
    { path: '/dashboard', name: '数据看板', icon: 'DesktopOutlined', component: './dashboard', access: 'canAnalyze', lazy: false },
    { path: '/dashboard/overview', name: '数据概览', component: './reports/overview', access: 'canAnalyze', hideInMenu: true, lazy: true },
    { path: '/dashboard/closed-loop', name: '闭环分析', component: './dashboard/closed-loop', access: 'canAnalyze', hideInMenu: true, lazy: true },
    { path: '/dashboard/weekly', name: '周报', component: './reports/weekly', access: 'canAnalyze', hideInMenu: true, lazy: true },
    { path: '/dashboard/monthly', name: '月报', component: './reports/monthly', access: 'canAnalyze', hideInMenu: true, lazy: true },

    // ───────── 2. 选题规划 ─────────
    // P1-08: 选题规划需 editor 及以上权限(canEdit)
    { path: '/topic-planner', name: '选题规划', icon: 'BulbOutlined', component: './topic-planner', access: 'canEdit', lazy: true },

    // ───────── 3. 内容中心（含 AI创作台4合1） ─────────
    // P1-08: 内容中心分组路由 access: 'canEdit'(editor 及以上)
    {
      path: '/content',
      name: '内容中心',
      icon: 'FileTextOutlined',
      access: 'canEdit',
      routes: [
        { path: '/content', redirect: '/content/list' },
        { path: '/content/list', name: '内容列表', component: './content/list', access: 'canEdit', lazy: true },
        { path: '/content/create', name: '创作内容', component: './content/create', access: 'canEdit', lazy: true },
        { path: '/content/multi-platform-adapt', name: '多平台适配', component: './content/multi-platform-adapt', access: 'canEdit', lazy: true },
        { path: '/content/:id/edit', name: '编辑内容', component: './content/edit', access: 'canEdit', hideInMenu: true, lazy: true },
        { path: '/content/:id/detail', name: '内容详情', component: './content/detail', access: 'canEdit', hideInMenu: true, lazy: true },
        { path: '/content/ai-image', name: 'AI创作台', icon: 'PictureOutlined', component: './ai-studio/image', access: 'canEdit', lazy: true },
        { path: '/content/ai-video', name: 'AI视频', component: './ai-studio/video', access: 'canEdit', hideInMenu: true, lazy: true },
        { path: '/content/ai-history', name: '生成历史', icon: 'HistoryOutlined', component: './ai-studio/history', access: 'canEdit', lazy: true },
        { path: '/content/mixcut', name: '智能混剪', component: './ai-studio/mixcut', access: 'canEdit', hideInMenu: true, lazy: true },
        { path: '/content/viral-replicator', name: '爆款复刻', component: './ai-studio/viral-replicator', access: 'canEdit', hideInMenu: true, lazy: true },
        { path: '/content/assets/images', name: '图片素材', icon: 'PictureOutlined', component: './assets/images', access: 'canEdit', lazy: true },
        { path: '/content/assets/videos', name: '视频素材', icon: 'VideoCameraOutlined', component: './assets/videos', access: 'canEdit', lazy: true },
        { path: '/content/assets/combinations', name: '组合预设', icon: 'AppstoreOutlined', component: './assets/combinations', access: 'canEdit', lazy: true },
        { path: '/content/assets/fixed-assets', name: '固定素材', icon: 'DatabaseOutlined', component: './assets/fixed-assets', access: 'canEdit', lazy: true },
      ],
    },

    // ───────── 4. 智能素材库（AI 语义化素材管理） ─────────
    // 后端 API 前缀：/api/smart-assets（18 个接口）
    // P1-08: 智能素材库需 editor 及以上权限(canEdit)
    {
      path: '/smart-assets',
      name: '智能库',
      icon: 'DatabaseOutlined',
      access: 'canEdit',
      routes: [
        { path: '/smart-assets', redirect: '/smart-assets/market' },
        { path: '/smart-assets/market', name: '素材市场', icon: 'AppstoreOutlined', component: './smart-asset', access: 'canEdit', lazy: true },
        { path: '/smart-assets/upload', name: '上传素材', icon: 'CloudUploadOutlined', component: './smart-asset/upload', access: 'canEdit', lazy: true },
        { path: '/smart-assets/semantic-create', name: '语义化创作', icon: 'ThunderboltOutlined', component: './smart-asset/semantic-create', access: 'canEdit', lazy: true },
        { path: '/smart-assets/clusters', name: '聚类管理', icon: 'BlockOutlined', component: './smart-asset/clusters', access: 'canEdit', lazy: true },
        { path: '/smart-assets/tags', name: '标签管理', icon: 'TagsOutlined', component: './smart-asset/tags', access: 'canEdit', lazy: true },
        { path: '/smart-assets/recycle-bin', name: '回收站', icon: 'DeleteOutlined', component: './smart-asset/recycle-bin', access: 'canEdit', lazy: true },
        { path: '/smart-assets/:id', name: '素材详情', component: './smart-asset/detail', access: 'canEdit', hideInMenu: true, lazy: true },
      ],
    },

    // ───────── 5. 数据采集 ─────────
    // P1-08: 数据采集需 analyst 及以上权限(canAnalyze)
    {
      path: '/collection',
      name: '数据采集',
      icon: 'SearchOutlined',
      access: 'canAnalyze',
      routes: [
        { path: '/collection', redirect: '/collection/search' },
        { path: '/collection/search', name: '多平台搜索', component: './collection/search', access: 'canAnalyze', lazy: true },
        { path: '/collection/tasks', name: '采集任务', component: './collection/tasks', access: 'canAnalyze', lazy: true },
        { path: '/collection/results', name: '采集结果', component: './collection/results', access: 'canAnalyze', lazy: true },
        { path: '/collection/analytics', name: '数据分析', component: './collection/analytics', access: 'canAnalyze', lazy: true },
        { path: '/collection/competitor', name: '对标分析', component: './collection/competitor', access: 'canAnalyze', lazy: true },
      ],
    },

    // ───────── 6. 账号矩阵 ─────────
    // P1-08: 账号矩阵需 operator 及以上权限(canOperate)
    {
      path: '/matrix',
      name: '账号矩阵',
      icon: 'ApartmentOutlined',
      access: 'canOperate',
      routes: [
        { path: '/matrix', redirect: '/matrix/accounts' },
        { path: '/matrix/accounts', name: '账号管理', component: './matrix/accounts', access: 'canOperate', lazy: true },
        { path: '/matrix/groups', name: '分组管理', component: './matrix/groups', access: 'canOperate', lazy: true },
        { path: '/matrix/publish', name: '发布管理', component: './matrix/publish', access: 'canOperate', lazy: true },
        { path: '/matrix/monitoring', name: '健康监控', component: './matrix/monitoring', access: 'canOperate', lazy: true },
        // Cookie 桥接层管理：OAuth 数据校准 + Cookie 降级通道（扫码登录/事件日志/校准记录/降级追踪）
        { path: '/matrix/cookie-bridge', name: 'Cookie 桥接', component: './matrix/cookie-bridge/index', access: 'canOperate', lazy: true },
      ],
    },

    // ───────── 7. 审核中心（内容分级审核工作流：初审→复审→终审） ─────────
    // P1-08: 审核中心需 editor 及以上权限(canEdit)
    { path: '/review', name: '审核中心', icon: 'AuditOutlined', component: './review/index', access: 'canEdit', lazy: true },

    // ───────── 8. 客户中心（5合1：线索/评分/获客/客服/跟进） ─────────
    // 主入口 /customer 渲染统一 5-Tab 页面（./customer/index）
    // 其他深链路由保留为兄弟路由，hideInMenu 但 URL 可直达
    // P1-08: 客户中心需 operator 及以上权限(canOperate)
    { path: '/customer', name: '客户中心', icon: 'TeamOutlined', component: './customer/index', access: 'canOperate', lazy: true },
    { path: '/customer/lead-engine', name: 'AI获客', component: './lead-engine/index', access: 'canOperate', hideInMenu: true, lazy: true },
    { path: '/customer/lead-engine/:id', name: '线索详情', component: './lead-engine/detail', access: 'canOperate', hideInMenu: true, lazy: true },
    { path: '/customer/leads', name: '线索池', component: './leads/inbox', access: 'canOperate', hideInMenu: true, lazy: true },
    { path: '/customer/scoring', name: '线索评分', component: './leads/scoring', access: 'canOperate', hideInMenu: true, lazy: true },
    { path: '/customer/service', name: '智能客服', component: './customer-service/index', access: 'canOperate', hideInMenu: true, lazy: true },
    { path: '/customer/followup', name: '客户跟进', component: './customer-followup/index', access: 'canOperate', hideInMenu: true, lazy: true },
    { path: '/customer/followup/tasks/:id', name: '跟进任务详情', component: './customer-followup/task-detail', access: 'canOperate', hideInMenu: true, lazy: true },
    { path: '/customer/followup/customers/:id', name: '客户详情', component: './customer-followup/customer-detail', access: 'canOperate', hideInMenu: true, lazy: true },

    // ───────── 9. 系统设置（含集成中心4合1） ─────────
    // P1-08: 系统设置分组路由 access: 'canLogin'(任何已认证用户可进入分组)
    //   - /settings/profile: canLogin(个人设置,任何已认证)
    //   - /settings/integrations, api-keys, model-config, platform, coze-config, system, roles, users: canAdmin(仅管理员)
    {
      path: '/settings',
      name: '系统设置',
      icon: 'SettingOutlined',
      access: 'canLogin',
      routes: [
        { path: '/settings', redirect: '/settings/profile' },
        { path: '/settings/profile', name: '个人设置', component: './settings/profile', access: 'canLogin', lazy: true },
        { path: '/settings/integrations', name: '集成中心', icon: 'ApiOutlined', component: './settings/api-keys', access: 'canAdmin', lazy: true },
        { path: '/settings/api-keys', name: 'API密钥', component: './settings/api-keys', access: 'canAdmin', hideInMenu: true, lazy: true },
        { path: '/settings/model-config', name: '模型配置中心', component: './settings/model-config', access: 'canAdmin', hideInMenu: true, lazy: true },
        { path: '/settings/platform', name: '平台集成', component: './settings/platform', access: 'canAdmin', hideInMenu: true, lazy: true },
        { path: '/settings/coze-config', name: 'Coze配置', component: './settings/coze-config/index', access: 'canAdmin', hideInMenu: true, lazy: true },
        { path: '/settings/system', name: '系统配置', component: './settings/system', access: 'canAdmin', lazy: true },
        { path: '/settings/roles', name: '角色管理', component: './settings/roles', access: 'canAdmin', lazy: true },
        { path: '/settings/roles/:id', name: '角色详情', component: './settings/roles/detail', access: 'canAdmin', hideInMenu: true, lazy: true },
        { path: '/settings/users', name: '用户管理', component: './settings/users', access: 'canAdmin', lazy: true },
      ],
    },
  ],
});
