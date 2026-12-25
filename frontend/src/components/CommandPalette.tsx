/**
 * CommandPalette —— 全局命令面板（Ctrl+K 唤起）
 *
 * 设计依据（任务4.1）：
 *   - 全局快捷键 Ctrl+K（Mac: Cmd+K）唤起，由 useKeyboardShortcuts 触发
 *   - 模糊搜索：路由 / 最近访问 5 个 / 收藏菜单 / 快捷操作（创建内容/发布/审核等）
 *   - 键盘导航：↑↓ 选择 / Enter 确认 / Esc 关闭
 *   - 玻璃质感（规范 4.2）+ Spring 物理动画（规范 6.2）
 *   - 完整键盘可达 + ARIA 标记（规范 9.3 可访问性）
 *
 * 与 sidebar 内的 CommandPalette（./layouts/components/sidebar/components/CommandPalette.tsx）
 * 共享 CommandEntry 类型契约，但本组件为全局挂载、增强支持「快捷操作」分组。
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import Icon from '@/components/Icon';
import type { IconName } from '@/components/Icon';
import type { CommandEntry } from '@/layouts/components/sidebar/types';
import './CommandPalette.less';

export interface GlobalCommandAction {
  /** 唯一标识 */
  id: string;
  /** 显示名称 */
  label: string;
  /** 所属分组名（如"快捷操作"） */
  groupLabel: string;
  /** 图标名 */
  icon: IconName;
  /** 执行回调（与路由二选一） */
  onRun?: () => void;
  /** 路由路径（与 onRun 二选一，若提供则 navigate） */
  path?: string;
  /** 关键词（用于增强搜索匹配） */
  keywords?: string[];
}

export interface CommandPaletteProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 路由条目（含 isRecent / isFavorite 标记） */
  entries: CommandEntry[];
  /** 快捷操作列表（创建内容/发布/审核等） */
  actions: GlobalCommandAction[];
}

/** 统一搜索条目（路由或快捷操作） */
interface SearchItem {
  /** 唯一 key */
  key: string;
  /** 显示名称 */
  label: string;
  /** 所属分组 */
  groupLabel: string;
  /** 图标 */
  icon: IconName;
  /** 类型 */
  kind: 'route' | 'action';
  /** 路径（路由项必填） */
  path?: string;
  /** 回调（快捷操作必填） */
  onRun?: () => void;
  /** 排序权重（收藏 < 最近 < 默认） */
  weight: number;
  /** 关键词（用于增强匹配） */
  keywords?: string[];
}

/** 高亮匹配文本片段 */
const renderHighlight = (text: string, query: string): React.ReactNode => {
  if (!query.trim()) return text;
  const lower = text.toLowerCase();
  const q = query.trim().toLowerCase();
  const idx = lower.indexOf(q);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="cmd-highlight">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
};

const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  entries,
  actions,
}) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 打开时聚焦输入框 + 重置状态
  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      const t = window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(t);
    }
  }, [open]);

  // 合并路由项与快捷操作为统一搜索条目
  const allItems = useMemo<SearchItem[]>(() => {
    const routes: SearchItem[] = entries.map((e) => ({
      key: `route-${e.path}`,
      label: e.label,
      groupLabel: e.groupLabel,
      icon: e.icon,
      kind: 'route' as const,
      path: e.path,
      weight: e.isFavorite ? 0 : e.isRecent ? 1 : 2,
    }));
    const acts: SearchItem[] = actions.map((a) => ({
      key: `action-${a.id}`,
      label: a.label,
      groupLabel: a.groupLabel,
      icon: a.icon,
      kind: 'action' as const,
      onRun: a.onRun,
      path: a.path,
      weight: 1,
      keywords: a.keywords,
    }));
    return [...routes, ...acts];
  }, [entries, actions]);

  // 过滤结果：无 query 时按权重排序；有 query 时模糊匹配
  const filtered = useMemo<SearchItem[]>(() => {
    if (!query.trim()) {
      return [...allItems].sort((a, b) => a.weight - b.weight);
    }
    const q = query.trim().toLowerCase();
    return allItems.filter((item) => {
      const baseMatch =
        item.label.toLowerCase().includes(q) ||
        item.groupLabel.toLowerCase().includes(q) ||
        (item.path?.toLowerCase().includes(q) ?? false);
      if (baseMatch) return true;
      // 关键词增强匹配（如"创建内容"匹配"new content"）
      return item.keywords?.some((kw) => kw.toLowerCase().includes(q)) ?? false;
    });
  }, [allItems, query]);

  // activeIndex 越界保护
  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(0);
    }
  }, [filtered.length, activeIndex]);

  const handleSelect = useCallback(
    (item: SearchItem) => {
      if (item.kind === 'route' && item.path) {
        navigate(item.path);
      } else if (item.kind === 'action') {
        if (item.path) {
          navigate(item.path);
        }
        item.onRun?.();
      }
      onClose();
    },
    [navigate, onClose],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % Math.max(filtered.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 < 0 ? Math.max(filtered.length - 1, 0) : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = filtered[activeIndex];
      if (item) handleSelect(item);
    }
  };

  // 滚动激活项到可视区
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>(`[data-cmd-idx="${activeIndex}"]`);
    active?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="global-cmd-palette__overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="全局命令面板"
        >
          <motion.div
            className="global-cmd-palette"
            initial={{ opacity: 0, y: -16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="global-cmd-palette__input-wrap">
              <Icon name="Search" size={18} className="global-cmd-palette__search-icon" />
              <input
                ref={inputRef}
                type="text"
                className="global-cmd-palette__input"
                placeholder="搜索路由、快捷操作、最近访问..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                aria-label="搜索命令"
                autoComplete="off"
                spellCheck={false}
              />
              <kbd className="global-cmd-palette__kbd-hint">ESC</kbd>
            </div>

            <div className="global-cmd-palette__list" ref={listRef}>
              {filtered.length === 0 && (
                <div className="global-cmd-palette__empty">无匹配结果</div>
              )}
              {filtered.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-cmd-idx={idx}
                    className={`global-cmd-palette__item${isActive ? ' global-cmd-palette__item--active' : ''}${item.kind === 'action' ? ' global-cmd-palette__item--action' : ''}`}
                    onClick={() => handleSelect(item)}
                    onMouseEnter={() => setActiveIndex(idx)}
                    aria-selected={isActive}
                    role="option"
                  >
                    <span className="global-cmd-palette__item-icon">
                      <Icon name={item.icon} size={16} />
                    </span>
                    <span className="global-cmd-palette__item-label">
                      {renderHighlight(item.label, query)}
                    </span>
                    <span className="global-cmd-palette__item-section">
                      {item.kind === 'action' ? '操作' : item.groupLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="global-cmd-palette__footer">
              <span className="global-cmd-palette__hint">
                <kbd>↑</kbd>
                <kbd>↓</kbd>
                选择
              </span>
              <span className="global-cmd-palette__hint">
                <kbd>Enter</kbd>
                确认
              </span>
              <span className="global-cmd-palette__hint">
                <kbd>Esc</kbd>
                关闭
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default CommandPalette;
