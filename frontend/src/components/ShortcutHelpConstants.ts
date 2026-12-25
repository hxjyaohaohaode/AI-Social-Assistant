/**
 * ShortcutHelp 常量与类型定义（任务4.4）
 *
 * 设计意图：将快捷键数据模型与默认列表从视图组件中抽离，
 *   便于在其他位置（如 useKeyboardShortcuts）复用，且让 ShortcutHelp.tsx 聚焦渲染。
 *
 * 信息时效：截至 2026-07-19
 */

/** 单个快捷键条目 */
export interface ShortcutEntry {
    /** 唯一标识 */
    id: string;
    /** 显示的组合键，如 ['Ctrl', 'K'] */
    keys: string[];
    /** 描述 */
    description: string;
    /** 所属分组 */
    group: 'navigation' | 'global' | 'list' | 'modal';
    /** 是否可禁用（系统级快捷键如 Esc 不可禁用） */
    disableable?: boolean;
}

/** 默认快捷键列表 */
export const DEFAULT_SHORTCUTS: ShortcutEntry[] = [
    // 导航类
    { id: 'nav.dashboard', keys: ['1'], description: '跳转到数据看板', group: 'navigation' },
    { id: 'nav.topic-planner', keys: ['2'], description: '跳转到选题规划', group: 'navigation' },
    { id: 'nav.content', keys: ['3'], description: '跳转到内容列表', group: 'navigation' },
    { id: 'nav.smart-assets', keys: ['4'], description: '跳转到智能素材库', group: 'navigation' },
    { id: 'nav.collection', keys: ['5'], description: '跳转到数据采集', group: 'navigation' },
    { id: 'nav.matrix', keys: ['6'], description: '跳转到账号矩阵', group: 'navigation' },
    { id: 'nav.customer', keys: ['7'], description: '跳转到客户中心', group: 'navigation' },
    { id: 'nav.settings', keys: ['8'], description: '跳转到系统设置', group: 'navigation' },
    // 全局操作类
    { id: 'global.command-palette', keys: ['Ctrl', 'K'], description: '唤起全局命令面板', group: 'global' },
    { id: 'global.toggle-sidebar', keys: ['Ctrl', 'B'], description: '折叠 / 展开侧边栏', group: 'global' },
    { id: 'global.create-content', keys: ['Ctrl', 'N'], description: '新建内容', group: 'global' },
    { id: 'global.shortcut-help', keys: ['Ctrl', '/'], description: '显示快捷键帮助', group: 'global' },
    // 列表/模态类
    { id: 'modal.close', keys: ['Esc'], description: '关闭当前弹窗 / 模态', group: 'modal', disableable: false },
];

/** 分组标题映射 */
export const GROUP_LABELS: Record<ShortcutEntry['group'], string> = {
    navigation: '快速导航',
    global: '全局操作',
    list: '列表操作',
    modal: '弹窗操作',
};

/** 分组排序 */
export const GROUP_ORDER: ShortcutEntry['group'][] = ['navigation', 'global', 'list', 'modal'];

/** localStorage 键名 */
export const STORAGE_KEY = 'app:shortcuts:disabled';

/** 读取已禁用的快捷键 ID 列表 */
export const loadDisabled = (): Set<string> => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return new Set();
        const arr = JSON.parse(raw) as string[];
        return new Set(arr);
    } catch {
        return new Set();
    }
};

/** 持久化已禁用的快捷键 ID 列表 */
export const saveDisabled = (ids: Set<string>): void => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(ids)));
    } catch {
        // 静默失败
    }
};
