/**
 * useCommandPalette —— 侧边栏命令面板状态 Hook（任务4 整合版）
 *
 * 职责（任务4 整合后精简）：
 *   1. 仅暴露 openPalette 状态 API（供 SidebarHeader 搜索按钮触发）
 *   2. 所有键盘快捷键统一由全局 useKeyboardShortcuts（src/hooks/useKeyboardShortcuts.ts）处理：
 *      - Ctrl+K → 全局 CommandPalette（BasicLayout 监听）
 *      - Ctrl+B → 折叠/展开侧边栏（Sidebar 监听 'app:toggle-sidebar' 事件）
 *      - Esc    → 关闭弹窗（BasicLayout 内部处理）
 *
 * 重构原因：
 *   原版同时监听 Ctrl+K / Ctrl+B / Esc，与任务4.3 全局 useKeyboardShortcuts
 *   产生重复触发冲突。本版精简为纯状态 API，键盘事件由全局统一管理。
 *
 * 信息时效：截至 2026-07-19
 */
import { useCallback, useState } from 'react';

interface UseCommandPaletteOptions {
    /** 兼容旧 API（已废弃，不再使用） */
    onToggleSidebar?: () => void;
    /** 是否启用（兼容旧 API，已废弃） */
    enabled?: boolean;
}

export interface CommandPaletteApi {
    /** 命令面板是否打开（向后兼容字段，不再驱动渲染） */
    open: boolean;
    /** 打开命令面板（触发全局自定义事件，由 BasicLayout 接收） */
    openPalette: () => void;
    /** 关闭命令面板（向后兼容 noop） */
    closePalette: () => void;
    /** 切换打开/关闭（向后兼容 noop） */
    togglePalette: () => void;
}

/** 全局命令面板打开事件名（与 BasicLayout 约定） */
const GLOBAL_OPEN_EVENT = 'app:open-command-palette';

export const useCommandPalette = (_options?: UseCommandPaletteOptions): CommandPaletteApi => {
    const [open, setOpen] = useState(false);

    const openPalette = useCallback(() => {
        setOpen(true);
        // 通知 BasicLayout 中的全局 CommandPalette 打开
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(GLOBAL_OPEN_EVENT));
        }
    }, []);
    const closePalette = useCallback(() => setOpen(false), []);
    const togglePalette = useCallback(() => setOpen((v) => !v), []);

    return { open, openPalette, closePalette, togglePalette };
};
