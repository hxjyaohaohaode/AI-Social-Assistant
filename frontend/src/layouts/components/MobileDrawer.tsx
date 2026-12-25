/**
 * MobileDrawer —— 移动端抽屉导航（Task 32 SubTask 32.2）
 *
 * 两种抽屉形态，均采用玻璃质感（规范 4.2）：
 * 1. 顶部下拉抽屉：从顶部下滑显示搜索框 + 快捷操作入口
 * 2. 侧边抽屉：从左侧滑出显示完整菜单树（复用 menuData.ts）
 *
 * 交互：侧边抽屉支持向左滑动手势关闭；点击遮罩关闭；仅移动端（<=768px）渲染。
 * 集成：在 BasicLayout 中条件渲染，由本组件自管理触发按钮与抽屉状态。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Input, Tag } from 'antd';
import Icon from '@/components/Icon';
import type { IconName } from '@/components/Icon';
import { useFilteredMenuGroups } from './sidebar/hooks/useFilteredMenu';
import type { SidebarGroupData, SidebarSubItem } from './sidebar/types';
import './MobileDrawer.less';

interface QuickAction {
  key: string;
  label: string;
  path: string;
  icon: IconName;
}

/** 快捷操作入口（顶部下拉抽屉） */
const QUICK_ACTIONS: QuickAction[] = [
  { key: 'copywriting', label: '文案生成', path: '/content/create', icon: 'Pencil' },
  { key: 'image', label: '图片生成', path: '/content/ai-image', icon: 'Image' },
  { key: 'video', label: '视频生成', path: '/content/ai-video', icon: 'Video' },
  { key: 'publish', label: '一键发布', path: '/matrix/publish', icon: 'Upload' },
  { key: 'leads', label: '线索收件箱', path: '/customer/leads', icon: 'Inbox' },
  { key: 'reports', label: '数据概览', path: '/dashboard/overview', icon: 'ChartLine' },
];

interface FlatEntry {
  path: string;
  label: string;
  groupLabel: string;
  icon: IconName;
}

/** 将菜单树扁平化为可搜索条目（含分组名） */
function flattenMenu(groups: readonly SidebarGroupData[]): FlatEntry[] {
  const result: FlatEntry[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      result.push({ path: item.path, label: item.label, groupLabel: group.label, icon: item.icon });
    }
  }
  return result;
}

const MobileDrawer: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [isMobile, setIsMobile] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [topOpen, setTopOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStartX = useRef(0);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth <= 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // 路由切换后自动关闭抽屉并清空搜索
  useEffect(() => {
    setSideOpen(false);
    setTopOpen(false);
    setKeyword('');
  }, [location.pathname]);

  // 2026-08-22：按权限码过滤菜单（useAccess），搜索条目与菜单树共用过滤结果
  const visibleMenuGroups = useFilteredMenuGroups();

  const flatEntries = useMemo(() => flattenMenu(visibleMenuGroups), [visibleMenuGroups]);
  const filteredEntries = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return flatEntries;
    return flatEntries.filter(
      (e) => e.label.toLowerCase().includes(kw) || e.groupLabel.toLowerCase().includes(kw),
    );
  }, [flatEntries, keyword]);

  const handleNavigate = useCallback((path: string) => navigate(path), [navigate]);

  /** 侧边抽屉手势关闭 */
  const handleDrawerTouchStart = useCallback((e: React.TouchEvent) => {
    setDragging(true);
    dragStartX.current = e.touches[0].clientX;
  }, []);
  const handleDrawerTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!dragging) return;
      setDragX(Math.min(0, e.touches[0].clientX - dragStartX.current));
    },
    [dragging],
  );
  const handleDrawerTouchEnd = useCallback(() => {
    if (!dragging) return;
    setDragging(false);
    if (dragX < -80) setSideOpen(false);
    setDragX(0);
  }, [dragging, dragX]);

  if (!isMobile || location.pathname === '/login') return null;

  /** 搜索结果列表（顶部与侧边抽屉共用） */
  const renderSearchResults = (limit?: number) => {
    const list = limit ? filteredEntries.slice(0, limit) : filteredEntries;
    if (list.length === 0) return <p className="mobile-drawer__empty">未找到匹配的菜单</p>;
    return list.map((entry) => (
      <button
        key={entry.path}
        type="button"
        className="mobile-drawer__item"
        onClick={() => handleNavigate(entry.path)}
      >
        <span className="mobile-drawer__item-icon">
          <Icon name={entry.icon} size={18} />
        </span>
        <span className="mobile-drawer__item-label">{entry.label}</span>
        <Tag className="mobile-drawer__item-group">{entry.groupLabel}</Tag>
      </button>
    ));
  };

  /** 完整菜单树（无搜索词时） */
  const renderMenuTree = () => {
    if (keyword.trim()) {
      return <div className="mobile-drawer__search-results">{renderSearchResults()}</div>;
    }
    return visibleMenuGroups.map((group) => (
      <div key={group.key} className="mobile-drawer__group">
        <div className="mobile-drawer__group-title">
          <Icon name={group.icon} size={16} />
          <span>{group.label}</span>
        </div>
        {group.items.map((item: SidebarSubItem) => {
          const active =
            location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
          return (
            <button
              key={item.path}
              type="button"
              className={`mobile-drawer__item${active ? ' mobile-drawer__item--active' : ''}`}
              onClick={() => handleNavigate(item.path)}
            >
              <span className="mobile-drawer__item-icon">
                <Icon name={item.icon} size={18} />
              </span>
              <span className="mobile-drawer__item-label">{item.label}</span>
            </button>
          );
        })}
      </div>
    ));
  };

  const renderHeader = (placeholder: string, autoFocus?: boolean) => (
    <div className="mobile-drawer__header">
      <Input
        prefix={<Icon name="Search" size={16} />}
        placeholder={placeholder}
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        allowClear
        variant="borderless"
        autoFocus={autoFocus}
      />
      <button
        type="button"
        className="mobile-drawer__close"
        aria-label="关闭"
        onClick={() => {
          setSideOpen(false);
          setTopOpen(false);
        }}
      >
        <Icon name="Close" size={18} />
      </button>
    </div>
  );

  return (
    <>
      {/* 触发按钮组：左侧汉堡打开侧边抽屉，顶部按钮打开搜索 */}
      <button
        type="button"
        className="mobile-drawer__trigger mobile-drawer__trigger--side"
        aria-label="打开菜单"
        onClick={() => setSideOpen(true)}
      >
        <Icon name="Menu" size={22} />
      </button>
      <button
        type="button"
        className="mobile-drawer__trigger mobile-drawer__trigger--top"
        aria-label="打开搜索"
        onClick={() => setTopOpen(true)}
      >
        <Icon name="Search" size={20} />
        <span className="mobile-drawer__trigger-text">搜索功能</span>
      </button>

      {/* 侧边抽屉：完整菜单树 + 搜索 */}
      {sideOpen && (
        <div className="mobile-drawer__overlay" onClick={() => setSideOpen(false)}>
          <div
            className="mobile-drawer__panel mobile-drawer__panel--side"
            style={{ transform: `translateX(${dragX}px)` }}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={handleDrawerTouchStart}
            onTouchMove={handleDrawerTouchMove}
            onTouchEnd={handleDrawerTouchEnd}
          >
            {renderHeader('搜索菜单...')}
            <nav className="mobile-drawer__body">{renderMenuTree()}</nav>
          </div>
        </div>
      )}

      {/* 顶部下拉抽屉：搜索 + 快捷操作 */}
      {topOpen && (
        <div
          className="mobile-drawer__overlay mobile-drawer__overlay--top"
          onClick={() => setTopOpen(false)}
        >
          <div
            className="mobile-drawer__panel mobile-drawer__panel--top"
            onClick={(e) => e.stopPropagation()}
          >
            {renderHeader('搜索功能或输入关键词...', true)}
            <div className="mobile-drawer__quick-actions">
              <div className="mobile-drawer__group-title">
                <Icon name="Zap" size={16} />
                <span>快捷操作</span>
              </div>
              <div className="mobile-drawer__chips">
                {QUICK_ACTIONS.map((action) => (
                  <button
                    key={action.key}
                    type="button"
                    className="mobile-drawer__chip"
                    onClick={() => handleNavigate(action.path)}
                  >
                    <Icon name={action.icon} size={16} />
                    <span>{action.label}</span>
                  </button>
                ))}
              </div>
            </div>
            {keyword.trim() && (
              <div className="mobile-drawer__search-results">{renderSearchResults(8)}</div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default MobileDrawer;
