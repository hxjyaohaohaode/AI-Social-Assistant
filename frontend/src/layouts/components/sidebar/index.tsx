/**
 * Sidebar —— 侧边栏主组件（复合结构）
 *
 * 设计依据：任务清单任务2 + 界面设计规范
 * 结构（参考 shadcn/ui Sidebar）：
 *   <Sidebar>
 *     <SidebarHeader>  Logo + 搜索框
 *     <SidebarContent> 主菜单（双层手风琴）
 *     <SidebarFooter>  设置快捷入口
 *     <SidebarRail />  拖拽调整宽度
 *   </Sidebar>
 *   <CommandPalette />  Ctrl+K 唤起
 *
 * 集成能力：
 * 1. 25+ 路由全部进入侧边栏（任务1）
 * 2. 双层手风琴（任务3）
 * 3. 激活态视觉：3px 主色竖线 + 半透明主色背景（任务4）
 * 4. 数字徽章（任务5）
 * 5. 拖拽调整宽度 + 双击切换折叠（任务6）
 * 6. 鼠标接近响应（任务7）
 * 7. 键盘快捷键 Ctrl+K / Ctrl+B（任务8）
 * 8. 搜索 + 最近访问 + 收藏（任务9）
 *
 * 严格类型：零 any，所有 props 显式标注
 */
import React, { useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { sidebarMenuGroups, SIDEBAR_DIMENSIONS } from './menuData';
import { useFilteredMenuGroups } from './hooks/useFilteredMenu';
import { useSidebarState } from './hooks/useSidebarState';
import { useCommandPalette } from './hooks/useCommandPalette';
import { useProximityHover } from './hooks/useProximityHover';
import useSidebarBadges from './hooks/useSidebarBadges';
import SidebarHeader from './components/SidebarHeader';
import SidebarFooter from './components/SidebarFooter';
import SidebarRail from './components/SidebarRail';
import SidebarGroup from './components/SidebarGroup';
import './Sidebar.less';

/**
 * 设计说明（任务4 整合后）：
 *   原 Sidebar 内部渲染的 CommandPalette 已移除，全局命令面板
 *   改由 BasicLayout 挂载（src/components/CommandPalette.tsx），
 *   通过 useKeyboardShortcuts 监听 Ctrl+K 触发。
 *   SidebarHeader 的搜索按钮通过 useCommandPalette.openPalette()
 *   派发 'app:open-command-palette' 自定义事件，由 BasicLayout 接收。
 *   useCommandPalette hook 仅保留 Ctrl+B 折叠侧边栏职责。
 */

/** 从路径计算所属分组 key（基于子菜单 path 前缀匹配） */
const findGroupKeyByPath = (pathname: string): string | null => {
  // 精确匹配优先
  for (const group of sidebarMenuGroups) {
    if (group.items.some((item) => item.path === pathname)) {
      return group.key;
    }
  }
  // 前缀匹配（处理 /content/:id/edit 等动态路由）
  for (const group of sidebarMenuGroups) {
    if (
      group.items.some(
        (item) =>
          item.path !== '/' && pathname.startsWith(item.path.split('/').slice(0, 2).join('/')),
      )
    ) {
      return group.key;
    }
  }
  return null;
};

/** 查找当前精确激活的路径（匹配路由表中真实存在的项） */
const findActivePath = (pathname: string): string | null => {
  // 精确匹配
  for (const group of sidebarMenuGroups) {
    for (const item of group.items) {
      if (item.path === pathname) {
        return item.path;
      }
    }
  }
  // 前缀匹配（取最长匹配项）
  let bestMatch: string | null = null;
  let bestLen = 0;
  for (const group of sidebarMenuGroups) {
    for (const item of group.items) {
      if (pathname.startsWith(item.path) && item.path.length > bestLen) {
        bestMatch = item.path;
        bestLen = item.path.length;
      }
    }
  }
  return bestMatch;
};

const Sidebar: React.FC = () => {
  const location = useLocation();

  // 2026-08-22：按权限码过滤菜单（useAccess），无权子项隐藏、空分组移除
  const visibleMenuGroups = useFilteredMenuGroups();

  // 计算激活分组与激活路径
  const activeGroupKey = useMemo(
    () => findGroupKeyByPath(location.pathname),
    [location.pathname],
  );
  const activePath = useMemo(
    () => findActivePath(location.pathname),
    [location.pathname],
  );

  // 状态管理
  const state = useSidebarState(activeGroupKey);

  // 徽章实时数据（30 秒自动刷新，失败时静默不显示对应徽章）
  const { badges: dynamicBadges } = useSidebarBadges();

  // 路由变化时记录最近访问
  useEffect(() => {
    if (activePath) {
      state.pushRecent(activePath);
    }
  }, [activePath, state.pushRecent]);

  // 命令面板（搜索按钮触发；键盘快捷键由全局 useKeyboardShortcuts 处理）
  const { openPalette } = useCommandPalette();

  // 监听 BasicLayout 派发的 'app:toggle-sidebar' 事件（Ctrl+B 由全局 Hook 触发）
  useEffect(() => {
    const handler = () => state.toggleCollapsed();
    window.addEventListener('app:toggle-sidebar', handler);
    return () => window.removeEventListener('app:toggle-sidebar', handler);
  }, [state]);

  // 鼠标接近响应
  const proximityRef = useProximityHover<HTMLElement>({
    proximityRadius: 100,
    smoothing: 100,
    falloff: 'smooth',
  });

  // 计算实际宽度：拖拽中优先使用 draggingWidth
  const currentWidth = state.draggingWidth ?? state.width;
  const effectiveWidth = state.collapsed
    ? SIDEBAR_DIMENSIONS.collapsedWidth
    : currentWidth;

  // 同步当前宽度到 :root，让 BasicLayout 的主内容区 padding-left 可跟随
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.setProperty(
      '--app-sidebar-width',
      `${effectiveWidth}px`,
    );
  }, [effectiveWidth]);

  // 注：原 commandEntries 计算已移除，全局 CommandPalette 由 BasicLayout 自行从 menuData 派生

  return (
    <>
      <aside
        ref={proximityRef}
        className={`app-sidebar${state.collapsed ? ' app-sidebar--collapsed' : ''}${state.draggingWidth !== null ? ' app-sidebar--dragging' : ''}`}
        style={
          {
            '--sidebar-w': `${effectiveWidth}px`,
          } as React.CSSProperties
        }
        aria-label="主导航"
      >
        <SidebarHeader
          collapsed={state.collapsed}
          onOpenCommandPalette={openPalette}
          onToggle={state.toggleCollapsed}
        />

        <nav className="app-sidebar__content" aria-label="主菜单">
          {visibleMenuGroups.map((group) => (
            <SidebarGroup
              key={group.key}
              group={group}
              expanded={state.expandedGroupKey === group.key}
              subCollapsed={Boolean(state.collapsedSubKeys[group.key])}
              sidebarCollapsed={state.collapsed}
              activePath={activePath ?? ''}
              hasActive={activeGroupKey === group.key}
              onToggleGroup={state.toggleGroup}
              onToggleSub={state.toggleSub}
              isFavorite={state.isFavorite}
              onToggleFavorite={state.toggleFavorite}
              onNavigate={state.pushRecent}
              dynamicBadges={dynamicBadges}
            />
          ))}
        </nav>

        <SidebarFooter collapsed={state.collapsed} />

        <SidebarRail
          width={currentWidth}
          collapsed={state.collapsed}
          onDragStart={state.beginDrag}
          onDragMove={state.updateDragWidth}
          onDragEnd={state.endDrag}
          onDoubleClick={state.toggleCollapsed}
        />
      </aside>

      {/* 全局 CommandPalette 由 BasicLayout 挂载（任务4.1） */}
    </>
  );
};

export default Sidebar;
