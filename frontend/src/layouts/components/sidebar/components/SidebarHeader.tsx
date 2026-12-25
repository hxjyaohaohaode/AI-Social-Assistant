/**
 * SidebarHeader —— 侧边栏顶部区域
 *
 * 组成：Logo + 折叠态切换按钮 + 搜索快捷入口（点击唤起命令面板）
 *
 * 设计依据：任务清单任务2 SidebarHeader 部分 + 界面设计规范 4.2 玻璃质感
 * - 折叠态：仅显示 Logo（圆角方形）
 * - 展开态：Logo + 标题 + 搜索框（点击聚焦到命令面板）
 * - 无边框（规范 7.1）：通过留白与背景色差异定义边界
 */
import React from 'react';
import Icon from '@/components/Icon';

interface SidebarHeaderProps {
  /** 是否折叠态 */
  collapsed: boolean;
  /** 点击搜索框时唤起命令面板 */
  onOpenCommandPalette: () => void;
  /** 切换折叠/展开 */
  onToggle: () => void;
}

const SidebarHeader: React.FC<SidebarHeaderProps> = ({
  collapsed,
  onOpenCommandPalette,
  onToggle,
}) => {
  return (
    <div className="sb-header">
      <button
        type="button"
        className="sb-header__brand"
        onClick={onToggle}
        aria-label={collapsed ? '展开侧边栏' : '折叠侧边栏'}
        title={collapsed ? '展开侧边栏' : '折叠侧边栏'}
      >
        <span className="sb-header__logo" aria-hidden="true">
          <Icon name="Sparkles" size={18} color="var(--color-accent)" />
        </span>
        {!collapsed && (
          <span className="sb-header__title">顺势而为</span>
        )}
      </button>

      {!collapsed && (
        <button
          type="button"
          className="sb-header__search"
          onClick={onOpenCommandPalette}
          aria-label="搜索菜单 (Ctrl+K)"
        >
          <Icon name="Search" size={14} className="sb-header__search-icon" />
          <span className="sb-header__search-placeholder">搜索菜单</span>
          <kbd className="sb-header__search-kbd">⌘K</kbd>
        </button>
      )}
    </div>
  );
};

export default SidebarHeader;
