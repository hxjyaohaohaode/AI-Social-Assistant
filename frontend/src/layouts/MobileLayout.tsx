/**
 * MobileLayout —— 移动端专用布局（任务1.2）
 *
 * 设计依据：《界面设计规范.md》
 *   - 第三章布局（非对称 + 全面展开平铺）
 *   - 第四章质感（4.2 玻璃顶部导航 + 4.5 极简扁平内容区）
 *   - 第七章透明无边框
 *
 * 结构：
 *   ┌────────────────────────────┐
 *   │ 顶部导航（logo + 标题 + 铃铛）│  ← 玻璃质感，固定顶部
 *   ├────────────────────────────┤
 *   │                            │
 *   │   内容区（可滚动）           │  ← padding-bottom 留 TabBar 空间
 *   │                            │
 *   ├────────────────────────────┤
 *   │ TabBar 5 核心入口           │  ← 见 MobileTabBar 组件
 *   └────────────────────────────┘
 *
 * 切换逻辑：
 *   - 由 layouts/index.tsx 根据窗口宽度（<768px）切换 BasicLayout/MobileLayout
 *   - 本组件仅负责移动端布局，不再自行检测宽度（避免双重判断）
 */
import React, { useMemo } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Badge } from 'antd';
import Icon from '@/components/Icon';
import MobileTabBar from '@/components/MobileTabBar';
import MobileDrawer from './components/MobileDrawer';
import { sidebarMenuGroups } from './components/sidebar/menuData';
import './MobileLayout.less';

/** logo 资源（复用现有品牌资产） */
import logoSvg from '@/assets/brand/logo.svg';

/**
 * 根据当前 pathname 从 menuData 推导页面标题
 * 匹配策略：精确匹配 → 前缀匹配（最长前缀优先）→ 默认"顺势而为"
 */
function derivePageTitle(pathname: string): string {
  const allItems = sidebarMenuGroups.flatMap((g) => g.items);
  // 精确匹配
  const exact = allItems.find((item) => item.path === pathname);
  if (exact) return exact.label;
  // 前缀匹配（最长前缀优先）
  const prefixMatches = allItems
    .filter((item) => pathname.startsWith(`${item.path}/`))
    .sort((a, b) => b.path.length - a.path.length);
  if (prefixMatches.length > 0) return prefixMatches[0].label;
  // 特殊路径兜底
  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) return '数据看板';
  if (pathname === '/content/create') return '创作内容';
  if (pathname === '/matrix/publish') return '矩阵发布';
  if (pathname === '/customer') return '客户中心';
  if (pathname === '/settings/profile') return '个人中心';
  return '顺势而为';
}

const MobileLayout: React.FC = () => {
  const location = useLocation();
  const pageTitle = useMemo(() => derivePageTitle(location.pathname), [location.pathname]);

  return (
    <div className="mobile-layout">
      {/* 顶部导航 — 玻璃质感，固定顶部，含菜单触发按钮（MobileDrawer 渲染） */}
      <header className="mobile-layout__header" role="banner">
        <div className="mobile-layout__header-left">
          {/* MobileDrawer 会渲染菜单触发按钮（汉堡 + 搜索） */}
          <MobileDrawer />
        </div>
        <div className="mobile-layout__header-title">
          <img src={logoSvg} alt="" className="mobile-layout__logo" aria-hidden="true" />
          <span className="mobile-layout__title">{pageTitle}</span>
        </div>
        <div className="mobile-layout__header-right">
          <Badge dot count={1} size="small" offset={[-2, 2]}>
            <button
              type="button"
              className="mobile-layout__bell"
              aria-label="通知"
              onClick={() => undefined}
            >
              <Icon name="Bell" size={20} />
            </button>
          </Badge>
        </div>
      </header>

      {/* 内容区 — 可滚动，底部留出 TabBar + 安全区高度 */}
      <main className="mobile-layout__content" role="main">
        <Outlet />
      </main>

      {/* 底部 TabBar — 5 核心入口，固定底部 */}
      <MobileTabBar />
    </div>
  );
};

export default MobileLayout;
