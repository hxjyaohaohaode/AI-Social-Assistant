/**
 * CommandPalette —— 命令面板组件（Ctrl+K 唤起）
 *
 * 设计依据：任务清单任务8 + 任务9
 * 功能：
 * 1. 路由模糊匹配（输入"线"匹配"线索收件箱"）
 * 2. 显示最近访问 5 项（基于 localStorage）
 * 3. 显示收藏菜单（用户星标收藏）
 * 4. 上下箭头选择，回车跳转
 * 5. 搜索结果高亮匹配文本
 * 6. Esc 关闭（在父级 Hook 中处理）
 *
 * 视觉：玻璃质感（规范 4.2）+ Spring 动画（规范 6.2）
 * 可访问性：完整键盘可达 + ARIA 标记 + 焦点环
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import Icon from '@/components/Icon';
import type { IconName } from '@/components/Icon';
import type { CommandEntry } from '../types';

interface CommandPaletteProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 全部菜单条目（已包含 isRecent/isFavorite 标记） */
  entries: CommandEntry[];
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
      // 延迟一帧确保 DOM 已挂载
      const t = window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(t);
    }
  }, [open]);

  /** 过滤结果：优先匹配，无 query 时按 收藏 > 最近 排序 */
  const filtered = useMemo<CommandEntry[]>(() => {
    if (!query.trim()) {
      // 无 query：收藏 → 最近 → 全部
      const fav = entries.filter((e) => e.isFavorite);
      const rec = entries.filter((e) => e.isRecent && !e.isFavorite);
      const others = entries.filter((e) => !e.isFavorite && !e.isRecent);
      return [...fav, ...rec, ...others];
    }
    const q = query.trim().toLowerCase();
    return entries.filter(
      (e) =>
        e.label.toLowerCase().includes(q) ||
        e.groupLabel.toLowerCase().includes(q) ||
        e.path.toLowerCase().includes(q),
    );
  }, [entries, query]);

  // activeIndex 越界保护
  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(0);
    }
  }, [filtered.length, activeIndex]);

  const handleSelect = useCallback(
    (entry: CommandEntry) => {
      navigate(entry.path);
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
      setActiveIndex((i) =>
        i - 1 < 0 ? Math.max(filtered.length - 1, 0) : i - 1,
      );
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
          className="cmd-palette__overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="命令面板"
        >
          <motion.div
            className="cmd-palette"
            initial={{ opacity: 0, y: -16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cmd-palette__input-wrap">
              <Icon name="Search" size={18} className="cmd-palette__search-icon" />
              <input
                ref={inputRef}
                type="text"
                className="cmd-palette__input"
                placeholder="搜索菜单或路由..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                aria-label="搜索菜单"
                autoComplete="off"
                spellCheck={false}
              />
              <kbd className="cmd-palette__kbd-hint">ESC</kbd>
            </div>

            <div className="cmd-palette__list" ref={listRef}>
              {filtered.length === 0 && (
                <div className="cmd-palette__empty">无匹配结果</div>
              )}
              {filtered.map((entry, idx) => {
                const isActive = idx === activeIndex;
                const sectionLabel = entry.isFavorite
                  ? '收藏'
                  : entry.isRecent
                    ? '最近'
                    : entry.groupLabel;
                return (
                  <button
                    key={`${entry.path}-${idx}`}
                    type="button"
                    data-cmd-idx={idx}
                    className={`cmd-palette__item${isActive ? ' cmd-palette__item--active' : ''}`}
                    onClick={() => handleSelect(entry)}
                    onMouseEnter={() => setActiveIndex(idx)}
                    aria-selected={isActive}
                    role="option"
                  >
                    <span className="cmd-palette__item-icon">
                      <Icon name={entry.icon as IconName} size={16} />
                    </span>
                    <span className="cmd-palette__item-label">
                      {renderHighlight(entry.label, query)}
                    </span>
                    <span className="cmd-palette__item-section">
                      {sectionLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default CommandPalette;
