/**
 * ShortcutHelp —— 快捷键帮助面板（任务4.4）
 *
 * 设计依据：
 *   - Ctrl+/ 唤起（由 useKeyboardShortcuts 触发）
 *   - 分组显示所有快捷键：导航 / 全局操作 / 列表 / 模态
 *   - 支持自定义启用/禁用（持久化到 localStorage）
 *
 * 设计规范合规（依据《界面设计规范.md》）：
 *   - 第二章 2.1：浅色基底
 *   - 第四章 4.2：玻璃质感模态
 *   - 第六章 6.2：Spring 物理动画
 *   - 第七章 7.1：无边框设计
 *   - 第九章 9.3：完整键盘可达 + Esc 关闭
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Switch, Tooltip } from 'antd';
import Icon from '@/components/Icon';
import {
    DEFAULT_SHORTCUTS,
    GROUP_LABELS,
    GROUP_ORDER,
    loadDisabled,
    saveDisabled,
    type ShortcutEntry,
} from './ShortcutHelpConstants';
import './ShortcutHelp.less';

// 兼容性 re-export：保持外部 import 路径不变
export { DEFAULT_SHORTCUTS };
export type { ShortcutEntry };

export interface ShortcutHelpProps {
    /** 是否打开 */
    open: boolean;
    /** 关闭回调 */
    onClose: () => void;
    /** 快捷键列表（默认使用 DEFAULT_SHORTCUTS） */
    shortcuts?: ShortcutEntry[];
    /** 当禁用列表变化时回调（供外部 useKeyboardShortcuts 同步状态） */
    onDisabledChange?: (disabledIds: Set<string>) => void;
}

const ShortcutHelp: React.FC<ShortcutHelpProps> = ({
    open,
    onClose,
    shortcuts = DEFAULT_SHORTCUTS,
    onDisabledChange,
}) => {
    const [disabledIds, setDisabledIds] = useState<Set<string>>(() => loadDisabled());

    // 同步状态到外部（如需让 useKeyboardShortcuts 据此禁用某些快捷键）
    useEffect(() => {
        onDisabledChange?.(disabledIds);
    }, [disabledIds, onDisabledChange]);

    /** 切换单个快捷键的启用/禁用 */
    const handleToggle = useCallback((id: string, checked: boolean) => {
        setDisabledIds((prev) => {
            const next = new Set(prev);
            if (checked) {
                next.delete(id);
            } else {
                next.add(id);
            }
            saveDisabled(next);
            return next;
        });
    }, []);

    /** 重置为默认（启用全部） */
    const handleReset = useCallback(() => {
        setDisabledIds(new Set());
        saveDisabled(new Set());
    }, []);

    /** 按分组组织 */
    const grouped = useMemo(() => {
        const map = new Map<ShortcutEntry['group'], ShortcutEntry[]>();
        GROUP_ORDER.forEach((g) => map.set(g, []));
        shortcuts.forEach((s) => {
            const arr = map.get(s.group);
            if (arr) arr.push(s);
        });
        return map;
    }, [shortcuts]);

    return (
        <AnimatePresence>
            {open && (
                <motion.div
                    className="shortcut-help__overlay"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    onClick={onClose}
                    role="dialog"
                    aria-modal="true"
                    aria-label="快捷键帮助"
                >
                    <motion.div
                        className="shortcut-help"
                        initial={{ opacity: 0, y: -16, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -8, scale: 0.98 }}
                        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="shortcut-help__header">
                            <div className="shortcut-help__title">
                                <Icon name="Keyboard" size={20} />
                                <span>快捷键帮助</span>
                            </div>
                            <button
                                type="button"
                                className="shortcut-help__close"
                                onClick={onClose}
                                aria-label="关闭"
                            >
                                <Icon name="Close" size={18} />
                            </button>
                        </div>

                        <div className="shortcut-help__content">
                            {GROUP_ORDER.map((group) => {
                                const items = grouped.get(group) ?? [];
                                if (items.length === 0) return null;
                                return (
                                    <div key={group} className="shortcut-help__group">
                                        <div className="shortcut-help__group-title">
                                            {GROUP_LABELS[group]}
                                        </div>
                                        <div className="shortcut-help__items">
                                            {items.map((entry) => {
                                                const isDisabled = disabledIds.has(entry.id);
                                                const canToggle = entry.disableable !== false;
                                                return (
                                                    <div
                                                        key={entry.id}
                                                        className={`shortcut-help__item${isDisabled ? ' shortcut-help__item--disabled' : ''}`}
                                                    >
                                                        <div className="shortcut-help__item-info">
                                                            <div className="shortcut-help__keys">
                                                                {entry.keys.map((k, idx) => (
                                                                    <React.Fragment key={k}>
                                                                        {idx > 0 && <span className="shortcut-help__plus">+</span>}
                                                                        <kbd className="shortcut-help__kbd">{k}</kbd>
                                                                    </React.Fragment>
                                                                ))}
                                                            </div>
                                                            <span className="shortcut-help__desc">{entry.description}</span>
                                                        </div>
                                                        {canToggle && (
                                                            <Tooltip title={isDisabled ? '点击启用' : '点击禁用'}>
                                                                <Switch
                                                                    size="small"
                                                                    checked={!isDisabled}
                                                                    onChange={(checked) => handleToggle(entry.id, checked)}
                                                                />
                                                            </Tooltip>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="shortcut-help__footer">
                            <span className="shortcut-help__hint">
                                <Icon name="Info" size={12} />
                                禁用的快捷键立即生效并持久化到本地
                            </span>
                            <button
                                type="button"
                                className="shortcut-help__reset"
                                onClick={handleReset}
                            >
                                重置为默认
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};

export default ShortcutHelp;
