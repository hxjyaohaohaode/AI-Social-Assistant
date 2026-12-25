/**
 * SidebarGroup —— 一级分组组件
 *
 * 设计依据：任务清单任务2 SidebarGroup + 任务3 双层手风琴 + 任务1 收起态 flyout
 * - 一级分组默认折叠，激活组自动展开
 * - 一级手风琴行为：点击展开新分组时关闭其他分组
 * - 二级子菜单列表（SidebarMenuSub）可独立折叠
 * - 折叠态（侧边栏整体）：
 *   a) hover 弹出二级菜单浮层（Popover + 玻璃质感），鼠标离开 300ms 延迟关闭
 *   b) 点击分组图标直接跳转到该分组第一个路由（保留快速导航能力）
 *   c) 浮层内子项点击后导航到对应路由并关闭浮层
 *
 * 视觉：玻璃质感 + Spring 动画（规范 6.2）
 * 激活分组：分组图标变为主色，分组标签字重加粗
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Popover } from 'antd';
import Icon from '@/components/Icon';
import type { SidebarGroupData, SidebarBadge as SidebarBadgeData } from '../types';
import SidebarMenuSub from './SidebarMenuSub';

interface SidebarGroupProps {
  /** 分组数据 */
  group: SidebarGroupData;
  /** 是否展开（一级手风琴状态） */
  expanded: boolean;
  /** 是否二级子菜单被用户折叠 */
  subCollapsed: boolean;
  /** 侧边栏整体是否折叠态 */
  sidebarCollapsed: boolean;
  /** 当前激活路径 */
  activePath: string;
  /** 该分组是否包含激活项 */
  hasActive: boolean;
  /** 切换分组展开 */
  onToggleGroup: (key: string) => void;
  /** 切换二级子菜单折叠 */
  onToggleSub: (key: string) => void;
  /** 收藏判断 */
  isFavorite: (path: string) => boolean;
  /** 切换收藏 */
  onToggleFavorite: (path: string) => void;
  /** 路由跳转回调 */
  onNavigate: (path: string) => void;
  /** 动态徽章映射（path → SidebarBadge），透传给 SidebarMenuSub */
  dynamicBadges?: Record<string, SidebarBadgeData>;
}

const SidebarGroup: React.FC<SidebarGroupProps> = ({
  group,
  expanded,
  subCollapsed,
  sidebarCollapsed,
  activePath,
  hasActive,
  onToggleGroup,
  onToggleSub,
  isFavorite,
  onToggleFavorite,
  onNavigate,
  dynamicBadges,
}) => {
  const navigate = useNavigate();
  // 收起态 flyout 浮层受控开关
  // 300ms 延迟关闭由 Popover 的 mouseLeaveDelay 实现，防止鼠标移动误触
  const [flyoutOpen, setFlyoutOpen] = useState(false);

  // 侧边栏展开时立即关闭 flyout，避免浮层残留
  useEffect(() => {
    if (!sidebarCollapsed) {
      setFlyoutOpen(false);
    }
  }, [sidebarCollapsed]);

  /**
   * 点击分组 header 行为：
   * - 折叠态：直接跳转到该分组第一个路由（快速导航），并关闭 flyout
   * - 展开态：切换一级手风琴
   */
  const handleClick = () => {
    if (sidebarCollapsed) {
      const firstPath = group.items[0]?.path;
      if (firstPath) {
        onNavigate(firstPath);
        navigate(firstPath);
      }
      setFlyoutOpen(false);
      return;
    }
    onToggleGroup(group.key);
  };

  /**
   * 点击折叠箭头（二级子菜单独立折叠）
   * 阻止冒泡，避免触发分组手风琴
   */
  const handleToggleSub = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleSub(group.key);
  };

  /**
   * Flyout 浮层内子项点击：导航到目标路由 + 关闭浮层
   */
  const handleFlyoutItemClick = (path: string) => {
    onNavigate(path);
    navigate(path);
    setFlyoutOpen(false);
  };

  // 二级子菜单是否展开：分组展开 且 子菜单未被独立折叠
  const subExpanded = expanded && !subCollapsed;

  // Flyout 浮层内容：分组标题 + 全部子项（图标 + 文字）
  const flyoutContent = (
    <div className="sb-flyout" role="menu" aria-label={group.label}>
      <div className="sb-flyout__header">{group.label}</div>
      <ul className="sb-flyout__list" role="list">
        {group.items.map((item) => {
          const isActive = activePath === item.path;
          return (
            <li key={item.path} className="sb-flyout__item-wrapper">
              <button
                type="button"
                className={`sb-flyout__item${isActive ? ' sb-flyout__item--active' : ''}`}
                onClick={() => handleFlyoutItemClick(item.path)}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
              >
                <span className="sb-flyout__icon" aria-hidden="true">
                  <Icon name={item.icon} size={15} />
                </span>
                <span className="sb-flyout__label">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  // 分组主体（收起态 + 展开态共用结构）
  const groupElement = (
    <div
      className={`sb-group${expanded ? ' sb-group--expanded' : ''}${hasActive ? ' sb-group--has-active' : ''}`}
      data-proximity-item
    >
      <button
        type="button"
        className="sb-group__header"
        onClick={handleClick}
        aria-expanded={expanded}
        aria-label={sidebarCollapsed ? group.label : undefined}
      >
        <span className="sb-group__icon" aria-hidden="true">
          <Icon name={group.icon} size={16} />
        </span>
        {!sidebarCollapsed && (
          <>
            <span className="sb-group__label">{group.label}</span>
            <span
              className={`sb-group__chevron${subCollapsed ? ' sb-group__chevron--collapsed' : ''}`}
              onClick={handleToggleSub}
              role="button"
              tabIndex={0}
              aria-label={subCollapsed ? '展开子菜单' : '折叠子菜单'}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleSub(group.key);
                }
              }}
            >
              <Icon name="ChevronDown" size={14} />
            </span>
          </>
        )}
      </button>

      {!sidebarCollapsed && (
        <SidebarMenuSub
          items={group.items}
          expanded={subExpanded}
          sidebarCollapsed={sidebarCollapsed}
          activePath={activePath}
          isFavorite={isFavorite}
          onToggleFavorite={onToggleFavorite}
          onNavigate={onNavigate}
          dynamicBadges={dynamicBadges}
        />
      )}
    </div>
  );

  // 收起态：用 Popover 包裹，hover 弹出二级菜单浮层（玻璃质感 + 300ms 延迟关闭）
  // getPopupContainer 指向 document.body，避免侧边栏 overflow:hidden 裁剪浮层
  if (sidebarCollapsed) {
    return (
      <Popover
        content={flyoutContent}
        trigger="hover"
        placement="right"
        mouseEnterDelay={0}
        mouseLeaveDelay={0.3}
        open={flyoutOpen}
        onOpenChange={setFlyoutOpen}
        overlayClassName="sb-flyout-popover"
        getPopupContainer={() => document.body}
        align={{ offset: [8, 0] }}
      >
        {groupElement}
      </Popover>
    );
  }

  return groupElement;
};

export default SidebarGroup;
