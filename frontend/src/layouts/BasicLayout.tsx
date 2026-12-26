import React, { useCallback, useEffect, useMemo, useState, lazy, Suspense } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import HeaderBar from './components/HeaderBar';
import MobileDrawer from './components/MobileDrawer';
import MobileTabBar from '@/components/MobileTabBar';
import Sidebar from './components/sidebar';
import PageTransition from '@/components/PageTransition';
import useKeyboardShortcuts from '@/hooks/useKeyboardShortcuts';
import { STORAGE_KEYS } from './components/sidebar/menuData';
import { useFilteredMenuGroups } from './components/sidebar/hooks/useFilteredMenu';
import type { CommandEntry } from './components/sidebar/types';
import { cssVariables } from '@/theme/tokens';
import { endRouteLoad, flushRoutePerformanceOnUnload } from '@/utils/route-performance';
import { initWebVitals, flushOnUnload as flushWebVitalsOnUnload } from '@/utils/performance-monitor';
import { buildCommandActions } from './components/commandActions';
import SuspenseFallback from './components/SuspenseFallback';
import './BasicLayout.less';

// ── 任务2.1：重型组件懒加载 ──
// OnboardingGuide/CommandPalette/ShortcutHelp 仅在特定交互时显示，
// 用 React.lazy + 动态 import 拆分为独立 chunk，避免进入首屏 bundle
const OnboardingGuide = lazy(() => import('@/components/OnboardingGuide'));
const CommandPalette = lazy(() => import('@/components/CommandPalette'));
const ShortcutHelp = lazy(() => import('@/components/ShortcutHelp'));

/**
 * 基础布局组件（任务4 全局能力整合版）
 *
 * 设计意图（依据《界面设计规范.md》第三章布局体系）：
 * - 侧边栏：复合结构（shadcn/ui 风格），自管理折叠/宽度/手风琴状态
 *   - 折叠态 72px，展开态默认 240px，拖拽区间 [200, 360]px
 *   - 双层手风琴 + 数字徽章 + 鼠标接近响应
 *   - 状态持久化到 localStorage（由 sidebar 模块内部管理）
 * - 内容区：padding-left 由 --app-sidebar-width CSS 变量动态控制
 * - 顶部：极简 HeaderBar（含 NotificationCenter 替代原 NotificationPopover）
 *
 * 任务4 新增全局能力（本组件挂载）：
 * - 4.1 全局 CommandPalette（Ctrl+K）：模糊搜索路由 + 快捷操作
 * - 4.2 NotificationCenter 已替换到 HeaderBar
 * - 4.3 useKeyboardShortcuts：Ctrl+K/B/N//, Esc, 1-8 数字键
 * - 4.4 ShortcutHelp（Ctrl+/）：快捷键帮助面板 + 自定义启用/禁用
 *
 * 架构说明：
 * - commandActions 配置抽离到 ./components/commandActions
 * - Suspense fallback 抽离到 ./components/SuspenseFallback
 * - 主文件聚焦布局组合与状态管理
 *
 * 信息时效：截至 2026-07-19
 */
const BasicLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  // ── 全局命令面板状态 ──
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  // ── 快捷键帮助面板状态 ──
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  // ── 已禁用的快捷键 ID 列表（由 ShortcutHelp 管理） ──
  const [disabledShortcuts, setDisabledShortcuts] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('app:shortcuts:disabled');
      if (!raw) return new Set();
      const arr = JSON.parse(raw) as string[];
      return new Set(arr);
    } catch {
      return new Set();
    }
  });

  /**
   * 注入设计令牌 CSS 变量到文档根
   * tokens.ts 中的 cssVariables 定义了 --color-*、--shadow-*、--glass-* 等变量
   */
  useEffect(() => {
    const styleId = 'design-tokens-css-variables';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = cssVariables;
  }, []);

  /**
   * 任务6.2：路由性能监控
   * - 路由变化时，endRouteLoad 会与 startRouteLoad（app.tsx onRouteChange）配对
   *   计算路由加载时长（含 lazy chunk 下载 + 首次渲染）
   * - 组件挂载时注册页面卸载 flush，确保最后一批指标不丢失
   */
  useEffect(() => {
    endRouteLoad(location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    flushRoutePerformanceOnUnload();
    // M-04（Task 2.3）：接通 Web Vitals 采集——initWebVitals 此前定义后从未被调用（死路径），
    // 后端 /api/metrics/web-vitals 接收端已就绪（modules/metrics），此处挂载即启用采集与批量上报
    void initWebVitals();
    flushWebVitalsOnUnload();
  }, []);

  /**
   * 判断当前是否为登录页 — 登录页不渲染布局框架
   */
  const isLoginPage = useMemo(() => {
    return location.pathname === '/login';
  }, [location.pathname]);

  /**
   * 监听 Sidebar 派发的 'app:open-command-palette' 事件
   * SidebarHeader 搜索按钮点击时派发，触发本组件打开全局命令面板
   */
  useEffect(() => {
    const handler = () => setCommandPaletteOpen(true);
    window.addEventListener('app:open-command-palette', handler);
    return () => window.removeEventListener('app:open-command-palette', handler);
  }, []);

  /**
   * 从 localStorage 读取 recents / favorites，构造命令面板条目
   * 每次打开面板时刷新一次（确保用户在 Sidebar 中的最新访问能反映到全局面板）
   */
  // 2026-08-22：命令面板条目同样按权限过滤，与侧边栏菜单保持一致
  const visibleMenuGroups = useFilteredMenuGroups();
  const commandEntries = useMemo<CommandEntry[]>(() => {
    if (!commandPaletteOpen) return [];
    let recents: string[] = [];
    let favorites: string[] = [];
    try {
      const rRaw = localStorage.getItem(STORAGE_KEYS.recents);
      if (rRaw) recents = JSON.parse(rRaw) as string[];
      const fRaw = localStorage.getItem(STORAGE_KEYS.favorites);
      if (fRaw) favorites = JSON.parse(fRaw) as string[];
    } catch {
      // 静默失败
    }
    const entries: CommandEntry[] = [];
    for (const group of visibleMenuGroups) {
      for (const item of group.items) {
        entries.push({
          path: item.path,
          label: item.label,
          groupLabel: group.label,
          icon: item.icon,
          isRecent: recents.includes(item.path),
          isFavorite: favorites.includes(item.path),
        });
      }
    }
    return entries;
  }, [commandPaletteOpen, visibleMenuGroups]);

  /** 快捷操作列表（配置抽离到 ./components/commandActions） */
  const showShortcutHelp = useCallback(() => setShortcutHelpOpen(true), []);
  const commandActions = useMemo(() => buildCommandActions(showShortcutHelp), [showShortcutHelp]);

  /** 关闭命令面板 */
  const closeCommandPalette = useCallback(() => setCommandPaletteOpen(false), []);
  /** 关闭快捷键帮助 */
  const closeShortcutHelp = useCallback(() => setShortcutHelpOpen(false), []);

  /** 切换侧边栏折叠（Ctrl+B）— 通过派发自定义事件通知 Sidebar */
  const toggleSidebar = useCallback(() => {
    // Sidebar 自身监听 Ctrl+B（由 useCommandPalette hook 处理），此处无需重复处理
    // 但仍提供回调供 useKeyboardShortcuts 调用，派发事件给 Sidebar 触发 toggle
    window.dispatchEvent(new CustomEvent('app:toggle-sidebar'));
  }, []);

  /** 新建内容（Ctrl+N） */
  const createContent = useCallback(() => {
    navigate('/content/create');
  }, [navigate]);

  /** Esc 关闭弹窗 */
  const closeActiveModal = useCallback(() => {
    setCommandPaletteOpen((open) => {
      if (open) return false;
      return open;
    });
    setShortcutHelpOpen((open) => {
      if (open) return false;
      return open;
    });
  }, []);

  /** 数字键路由跳转 */
  const navigateTo = useCallback(
    (path: string) => {
      navigate(path);
    },
    [navigate],
  );

  // 注册全局快捷键（任务4.3）
  useKeyboardShortcuts({
    onOpenCommandPalette: () => setCommandPaletteOpen((v) => !v),
    onToggleSidebar: toggleSidebar,
    onCreateContent: createContent,
    onShowShortcutHelp: showShortcutHelp,
    onCloseModal: closeActiveModal,
    onNavigate: navigateTo,
    enabled: !isLoginPage,
  });

  /** ShortcutHelp 禁用列表变化回调 */
  const handleDisabledChange = useCallback((ids: Set<string>) => {
    setDisabledShortcuts(new Set(ids));
  }, []);

  if (isLoginPage) {
    return <Outlet />;
  }

  return (
    <div className="layout-shell">
      {/* 侧边栏 — 复合结构，自管理状态 */}
      <div className="layout-shell__sidebar-wrapper">
        <Sidebar />
      </div>

      {/* 主内容区 — padding-left 由 --app-sidebar-width 控制 */}
      <div className="layout-shell__main">
        {/* 顶部 — 极简，无边框，右对齐 */}
        <header className="layout-shell__header">
          <MobileDrawer />
          <HeaderBar />
        </header>

        {/* 内容区 — Outlet 渲染路由页面（PageTransition 提供路由切换动画，UX 任务 4.1） */}
        <main className="layout-shell__content">
          <PageTransition location={location}>
            <Outlet />
          </PageTransition>
        </main>

        {/* 底部 — 极简页脚，右对齐 */}
        <footer className="layout-shell__footer">
          <span>顺势而为AI矩阵 — 智能体运营平台</span>
          <span className="layout-shell__footer-separator">·</span>
          <span>&copy;2026</span>
        </footer>
      </div>

      <MobileTabBar />

      {/* 引导层 — 必须在 Router 上下文内，因内部使用了 useNavigate */}
      {/* 任务2.1：OnboardingGuide 懒加载，fallback 为 null（不阻塞用户） */}
      <Suspense fallback={null}>
        <OnboardingGuide />
      </Suspense>

      {/* 任务4.1 全局命令面板（Ctrl+K） */}
      {/* 任务2.1：CommandPalette 懒加载，fallback 为浮层 Spin */}
      <Suspense fallback={<SuspenseFallback label="命令面板加载中" />}>
        <CommandPalette
          open={commandPaletteOpen}
          onClose={closeCommandPalette}
          entries={commandEntries}
          actions={commandActions}
        />
      </Suspense>

      {/* 任务4.4 快捷键帮助面板（Ctrl+/） */}
      {/* 任务2.1：ShortcutHelp 懒加载，fallback 为浮层 Spin */}
      <Suspense fallback={<SuspenseFallback label="快捷键帮助加载中" />}>
        <ShortcutHelp
          open={shortcutHelpOpen}
          onClose={closeShortcutHelp}
          onDisabledChange={handleDisabledChange}
        />
      </Suspense>

      {/* disabledShortcuts 当前仅作为状态同步展示，未来可扩展用于禁用具体快捷键 */}
      {/* eslint-disable-next-line @typescript-eslint/no-unused-vars */}
      <span style={{ display: 'none' }} aria-hidden="true">
        {disabledShortcuts.size}
      </span>
    </div>
  );
};

export default BasicLayout;
