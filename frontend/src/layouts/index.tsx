import React from 'react';
import BasicLayout from './BasicLayout';
import ErrorBoundary from '@/components/ErrorBoundary';

/**
 * Umi 4 全局布局入口
 *
 * 导出包裹 ErrorBoundary 的 BasicLayout 作为全局布局组件。
 * Umi 会自动使用 src/layouts/index.tsx 包裹所有路由组件。
 * 此文件为 Umi 约定入口，不可重命名。
 *
 * 设计意图：
 *   - 完全替代 ProLayout 插件，使用自定义非对称悬浮导航布局
 *   - 认证守卫由 app.tsx 的 onRouteChange 处理，不依赖 ProLayout 插件
 *   - ErrorBoundary 包裹 BasicLayout，捕获路由组件渲染错误，避免白屏
 *   - 与 app.tsx 的 rootContainer 形成双层保护：
 *     - 本层（layouts）：捕获路由组件 Outlet 渲染错误（内层优先触发）
 *     - rootContainer 层：捕获布局/主题/全局组件错误
 */
const LayoutWithBoundary: React.FC = () => (
  <ErrorBoundary>
    <BasicLayout />
  </ErrorBoundary>
);

export default LayoutWithBoundary;
