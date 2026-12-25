/**
 * SidebarMenuSub —— 二级子菜单列表
 *
 * 设计依据：任务清单任务2 SidebarMenuSub + 任务3 双层手风琴
 * - 子菜单项为路由直达入口
 * - 每项有图标 + 标签 + 可选徽章 + 可选收藏星标
 * - 激活态：左侧 3px 主色竖线 + 半透明主色背景 + 字重加粗（任务清单任务4）
 * - 使用 motion 实现高度从 0→auto + opacity 0→1 的 Spring 动画（任务3）
 *
 * 性能：仅操作 transform/opacity（规范 6.1）
 * 无障碍：尊重 prefers-reduced-motion（由 CSS 处理降级）
 */
import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import Icon from '@/components/Icon';
import type { SidebarSubItem, SidebarBadge as SidebarBadgeData } from '../types';
import SidebarBadge from './SidebarBadge';

interface SidebarMenuSubProps {
  /** 子菜单项列表 */
  items: SidebarSubItem[];
  /** 是否展开（控制动画） */
  expanded: boolean;
  /** 是否折叠态（侧边栏整体折叠时） */
  sidebarCollapsed: boolean;
  /** 当前激活路径 */
  activePath: string;
  /** 收藏判断函数 */
  isFavorite: (path: string) => boolean;
  /** 切换收藏 */
  onToggleFavorite: (path: string) => void;
  /** 点击菜单项回调（用于记录最近访问） */
  onNavigate: (path: string) => void;
  /** 动态徽章映射（path → SidebarBadge），优先级高于 item.badge 静态配置 */
  dynamicBadges?: Record<string, SidebarBadgeData>;
}

const SidebarMenuSub: React.FC<SidebarMenuSubProps> = ({
  items,
  expanded,
  sidebarCollapsed,
  activePath,
  isFavorite,
  onToggleFavorite,
  onNavigate,
  dynamicBadges,
}) => {
  const navigate = useNavigate();

  const handleItemClick = (path: string) => {
    onNavigate(path);
    navigate(path);
  };

  // 折叠态不渲染子菜单
  if (sidebarCollapsed) return null;

  return (
    <AnimatePresence initial={false}>
      {expanded && (
        <motion.div
          className="sb-menu-sub"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{
            duration: 0.3,
            ease: [0.16, 1, 0.3, 1],
          }}
          aria-hidden={!expanded}
        >
          <ul className="sb-menu-sub__list" role="list">
            {items.map((item) => {
              const isActive = activePath === item.path;
              const isFav = isFavorite(item.path);
              // 动态徽章优先于静态 badge 配置
              const badgeData = dynamicBadges?.[item.path] ?? item.badge;
              return (
                <li key={item.path} className="sb-menu-sub__item-wrapper">
                  <button
                    type="button"
                    className={`sb-menu-sub__item${isActive ? ' sb-menu-sub__item--active' : ''}`}
                    onClick={() => handleItemClick(item.path)}
                    aria-current={isActive ? 'page' : undefined}
                    title={item.label}
                    data-proximity-item
                  >
                    <span className="sb-menu-sub__icon" aria-hidden="true">
                      <Icon name={item.icon} size={15} />
                    </span>
                    <span className="sb-menu-sub__label">{item.label}</span>
                    {badgeData && <SidebarBadge data={badgeData} />}
                  </button>
                  {/* 收藏星标 — 仅在 hover 时显现 */}
                  <button
                    type="button"
                    className={`sb-menu-sub__fav${isFav ? ' sb-menu-sub__fav--active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(item.path);
                    }}
                    aria-label={isFav ? '取消收藏' : '收藏'}
                    title={isFav ? '取消收藏' : '收藏'}
                  >
                    <Icon name="Star" size={13} fill={isFav} />
                  </button>
                </li>
              );
            })}
          </ul>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default SidebarMenuSub;
