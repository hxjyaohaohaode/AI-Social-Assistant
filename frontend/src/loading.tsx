/**
 * 全局路由加载组件（Umi 4 约定）
 *
 * 设计意图：
 *   Umi 4 默认按页拆包（React.lazy），路由切换时会异步加载目标页面的 chunk。
 *   本文件作为 Suspense fallback，在 chunk 加载期间渲染 RouteLoading 骨架屏，
 *   避免用户面对空白屏幕，提升感知性能。
 *
 * Umi 4 约定说明：
 *   - Umi 4 通过 src/loading.tsx 文件约定全局加载组件（非顶层 config.loading 配置）
 *   - 路由级 loading 字段为字符串标识符（在 useRouteProps() 中查找），非组件路径
 *   - 本项目所有路由共享同一个加载组件，无需路由级 loading 字段差异化
 *
 * 来源：
 *   - https://umijs.org/docs/guides/routes （Umi 4 默认按页拆包 + loading.tsx 约定）
 *   - https://github.com/umijs/umi/issues/11143#issuecomment-1545855328 （src/loading.tsx 全局加载约定）
 *   - https://github.com/umijs/umi/issues/12184#issuecomment-1986183933 （route.loading 字符串标识符机制）
 *
 * 信息时效：截至 2026-07-30
 */
import React from 'react';
import RouteLoading from '@/components/RouteLoading';

/**
 * 全局路由加载组件
 *
 * 被 Umi 4 自动作为 Suspense fallback 使用，无需手动在路由中引用。
 * 所有按页拆包的路由在 chunk 加载期间都会渲染此组件。
 */
const Loading: React.FC = () => {
  return <RouteLoading />;
};

export default Loading;
