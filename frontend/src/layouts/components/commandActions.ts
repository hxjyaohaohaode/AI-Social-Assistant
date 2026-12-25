import type { GlobalCommandAction } from '@/components/CommandPalette';

/**
 * 全局命令面板快捷操作列表构建器（从 BasicLayout.tsx 抽离）
 *
 * 设计意图：
 * - 与路由项二选一，由 CommandPalette 渲染为「操作」分组
 * - 包含：新建内容 / 创建选题 / 去发布 / 上传素材 / 显示快捷键帮助
 *
 * 抽离原因：
 * - commandActions 为纯数据配置，唯一动态依赖是 onShowShortcutHelp 回调
 * - 通过工厂函数注入回调，保持主文件聚焦状态管理
 */
export function buildCommandActions(onShowShortcutHelp: () => void): GlobalCommandAction[] {
    return [
        {
            id: 'action.create-content',
            label: '新建内容',
            groupLabel: '快捷操作',
            icon: 'FilePlus',
            path: '/content/create',
            keywords: ['create content', 'new content', '新建', '创作'],
        },
        {
            id: 'action.create-topic',
            label: '创建选题',
            groupLabel: '快捷操作',
            icon: 'Lightbulb',
            path: '/topic-planner',
            keywords: ['topic', '选题', '热点'],
        },
        {
            id: 'action.publish',
            label: '去发布',
            groupLabel: '快捷操作',
            icon: 'Upload',
            path: '/matrix/publish',
            keywords: ['publish', '发布', '矩阵'],
        },
        {
            id: 'action.create-asset',
            label: '上传素材',
            groupLabel: '快捷操作',
            icon: 'Upload',
            path: '/smart-assets/upload',
            keywords: ['asset', 'upload', '素材', '上传'],
        },
        {
            id: 'action.shortcut-help',
            label: '显示快捷键帮助',
            groupLabel: '快捷操作',
            icon: 'Keyboard',
            onRun: onShowShortcutHelp,
            keywords: ['help', 'shortcut', '快捷键', '帮助'],
        },
    ];
}
