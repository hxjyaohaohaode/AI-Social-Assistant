/**
 * MobileTabBar —— 移动端底部 TabBar（5 核心入口）
 *
 * 设计依据：《界面设计规范.md》
 *   - 第二章色彩（玻璃质感 rgba(250,249,247,0.78) + blur(20px)）
 *   - 第四章质感（4.4 黏土拟态 — 中间"创作"按钮凸起）
 *   - 第六章动效（Spring 物理 + 60fps + 触摸反馈）
 *
 * 5 核心入口（任务1 spec）：
 *   1. 首页（/dashboard）       — 数据看板
 *   2. 创作（/content/create）   — 内容创建（凸起，黏土拟态）
 *   3. 发布（/matrix/publish）   — 矩阵发布
 *   4. 客户（/customer）         — 客户中心
 *   5. 我的（/settings/profile） — 个人中心
 *
 * 滑动选择（钉钉风格）：手指在 TabBar 滑动时高亮跟随，松手跳转。
 * 无障碍：完整键盘可达 + aria-current + 触控区域 ≥ 44px。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import Icon from '@/components/Icon';
import { useFilteredMenuGroups } from '@/layouts/components/sidebar/hooks/useFilteredMenu';
import type { IconName } from '@/components/Icon';
import './index.less';

interface MobileTabItem {
  key: string;
  label: string;
  icon: IconName;
  /** 是否为凸起按钮（黏土拟态） */
  raised?: boolean;
}

/** 5 个核心入口（任务1 spec：首页/创作/发布/客户/我的） */
const allTabs: MobileTabItem[] = [
  { key: '/dashboard', label: '首页', icon: 'LayoutDashboard' },
  { key: '/content/create', label: '创作', icon: 'Plus', raised: true },
  { key: '/matrix/publish', label: '发布', icon: 'Upload' },
  { key: '/customer', label: '客户', icon: 'Users' },
  { key: '/settings/profile', label: '我的', icon: 'User' },
];

const MobileTabBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const groups = useFilteredMenuGroups();
  const tabs = useMemo(() => {
    const paths = new Set(groups.flatMap((group) => group.items.map((item) => item.path)));
    return allTabs.filter((tab) => paths.has(tab.key));
  }, [groups]);
  const [visible, setVisible] = useState(false);
  /** 滑动过程中当前高亮的 tab 索引；-1 表示非滑动态 */
  const [slideIndex, setSlideIndex] = useState(-1);
  const navRef = useRef<HTMLElement>(null);
  const currentPath = location.pathname;

  // 监听窗口宽度切换可见性（仅移动端 <=768px 显示）
  useEffect(() => {
    const check = () => setVisible(window.innerWidth <= 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  /** 根据 touch 坐标定位到对应 tab 索引 */
  const resolveIndexFromTouch = useCallback((clientX: number): number => {
    const nav = navRef.current;
    if (!nav || !tabs.length) return -1;
    const rect = nav.getBoundingClientRect();
    const relativeX = clientX - rect.left;
    if (relativeX < 0 || relativeX > rect.width) return -1;
    const slotWidth = rect.width / tabs.length;
    const idx = Math.floor(relativeX / slotWidth);
    return idx >= 0 && idx < tabs.length ? idx : -1;
  }, [tabs.length]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const idx = resolveIndexFromTouch(e.touches[0].clientX);
      if (idx >= 0) setSlideIndex(idx);
    },
    [resolveIndexFromTouch],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      const idx = resolveIndexFromTouch(e.touches[0].clientX);
      if (idx >= 0) setSlideIndex(idx);
    },
    [resolveIndexFromTouch],
  );

  const handleTouchEnd = useCallback(() => {
    const target = tabs[slideIndex];
    setSlideIndex(-1);
    if (target && target.key !== currentPath) navigate(target.key);
  }, [navigate, currentPath, slideIndex, tabs]);

  // 登录页或桌面端不渲染（所有 Hooks 必须在此 early return 之前调用完毕）
  if (!visible || !tabs.length || currentPath === '/login') return null;

  // 计算当前激活的 tab（前缀匹配，取最长匹配项）
  const activeTab = tabs
    .filter((t) => currentPath === t.key || currentPath.startsWith(`${t.key}/`))
    .sort((a, b) => b.key.length - a.key.length)[0];
  const activeKey = activeTab?.key ?? '';

  const handleTabClick = (path: string) => {
    navigate(path);
  };

  return (
    <nav
      ref={navRef}
      className="mobile-tab-bar"
      role="tablist"
      aria-label="主导航"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => setSlideIndex(-1)}
    >
      <div className="mobile-tab-bar__scroll">
        {tabs.map((tab, index) => {
          const isActive = activeKey === tab.key;
          const isSliding = slideIndex === index;
          const highlight = isSliding && !isActive;
          const className = [
            'mobile-tab-item',
            isActive ? 'mobile-tab-active' : '',
            highlight ? 'mobile-tab-slide' : '',
            tab.raised ? 'mobile-tab-raised' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-current={isActive ? 'page' : undefined}
              className={className}
              onClick={() => handleTabClick(tab.key)}
            >
              <span className="mobile-tab-icon" aria-hidden="true">
                <Icon name={tab.icon} size={tab.raised ? 26 : 20} />
              </span>
              <span className="mobile-tab-label">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileTabBar;
