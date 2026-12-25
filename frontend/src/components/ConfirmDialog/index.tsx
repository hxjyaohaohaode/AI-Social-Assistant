/**
 * 全局确认对话框服务（UX 优化任务 1.4）
 *
 * 基于 antd v5 的 App.useApp() modal 实例封装，提供：
 *   - delete   危险删除（红色 OK 按钮 + 警告图标）
 *   - warning  警告操作（橙色警告图标）
 *   - info     普通信息确认
 *   - batchDelete 批量删除（显示数量）
 *
 * 使用方式：
 *   const confirm = useConfirm();
 *   confirm.delete({
 *     title: '删除内容',
 *     content: '删除后无法恢复，确定要删除吗？',
 *     onOk: async () => { await api.delete(id); },
 *   });
 *   confirm.batchDelete(selectedIds.length, {
 *     content: '将选中的 N 项移入回收站',
 *     onOk: async () => { await api.batchDelete(selectedIds); },
 *   });
 *
 * 设计依据：
 *   - 使用 App.useApp() 而非静态 Modal.confirm，确保主题一致（antd v5 推荐）
 *   - 危险操作（delete）使用红色 OK 按钮 + ExclamationCircle 图标，强化警示
 *   - 异步 onOk 自动显示 loading，避免重复点击
 *   - 中文文案模板（依据项目规则）
 *
 * 信息时效：截至 2026-07-19
 */
import { App } from 'antd';
import { useCallback, useMemo } from 'react';
import { ExclamationCircleFilled, WarningFilled, InfoCircleFilled, DeleteOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';

/** antd Modal 静态方法实例类型（来自 App.useApp().modal） */
type ModalStaticInstance = ReturnType<typeof App.useApp>['modal'];

/** 确认对话框类型 */
export type ConfirmType = 'delete' | 'warning' | 'info';

/** 基础确认配置 */
export interface ConfirmOptions {
    /** 标题，默认走预设文案 */
    title?: ReactNode;
    /** 内容文案 */
    content?: ReactNode;
    /** OK 按钮文案 */
    okText?: string;
    /** 取消按钮文案 */
    cancelText?: string;
    /** 异步确认回调，返回 Promise 时自动显示 loading，reject 或 throw 会阻止关闭 */
    onOk?: () => void | Promise<void>;
    /** 取消回调 */
    onCancel?: () => void;
    /** 额外的 OK 按钮属性（如 disabled） */
    okButtonProps?: Record<string, unknown>;
}

/** 批量删除配置 */
export interface BatchDeleteOptions extends Omit<ConfirmOptions, 'okText'> {
    /** 删除数量，自动渲染到 content 模板 */
    count: number;
    /** 是否走回收站流程（影响文案），默认 true */
    recycleBin?: boolean;
}

/** 确认对话框服务接口 */
export interface ConfirmService {
    /** 删除确认（红色 OK） */
    delete: (opts: ConfirmOptions) => void;
    /** 警告确认 */
    warning: (opts: ConfirmOptions) => void;
    /** 信息确认 */
    info: (opts: ConfirmOptions) => void;
    /** 批量删除（自动注入数量文案） */
    batchDelete: (opts: BatchDeleteOptions) => void;
    /** 发布确认 */
    publish: (opts: ConfirmOptions) => void;
    /** 解绑确认 */
    unbind: (opts: ConfirmOptions) => void;
    /** 暴露底层 modal 实例（兼容已有调用模式） */
    raw: ModalStaticInstance;
}

/** 各类型的视觉配置（图标 / OK 按钮是否危险 / 默认 OK 文案） */
const TYPE_VISUAL: Record<
    ConfirmType | 'publish' | 'unbind',
    { icon: ReactNode; danger: boolean; defaultOkText: string; defaultTitle: string }
> = {
    delete: {
        icon: <ExclamationCircleFilled style={{ color: '#E85D5D' }} />,
        danger: true,
        defaultOkText: '确认删除',
        defaultTitle: '删除确认',
    },
    warning: {
        icon: <WarningFilled style={{ color: '#E8A838' }} />,
        danger: false,
        defaultOkText: '确认',
        defaultTitle: '操作确认',
    },
    info: {
        icon: <InfoCircleFilled style={{ color: '#4A6FA5' }} />,
        danger: false,
        defaultOkText: '确认',
        defaultTitle: '提示',
    },
    publish: {
        icon: <WarningFilled style={{ color: '#E8A838' }} />,
        danger: false,
        defaultOkText: '确认发布',
        defaultTitle: '发布确认',
    },
    unbind: {
        icon: <DeleteOutlined style={{ color: '#E85D5D' }} />,
        danger: true,
        defaultOkText: '确认解绑',
        defaultTitle: '解绑确认',
    },
};

/**
 * 确认对话框服务 Hook —— 在任意 React 组件内调用获取 Confirm 服务。
 *
 * 注意：必须在 App 上下文内使用（项目已在 app.tsx 中包裹 <AntApp>）。
 */
export function useConfirm(): ConfirmService {
    const { modal } = App.useApp();

    /** 通用确认实现：根据 type 应用预设视觉与文案 */
    const show = useCallback(
        (
            type: ConfirmType | 'publish' | 'unbind',
            opts: ConfirmOptions,
        ) => {
            const visual = TYPE_VISUAL[type];
            modal.confirm({
                title: opts.title ?? visual.defaultTitle,
                icon: visual.icon,
                content: opts.content,
                okText: opts.okText ?? visual.defaultOkText,
                cancelText: opts.cancelText ?? '取消',
                okButtonProps: {
                    danger: visual.danger,
                    ...opts.okButtonProps,
                },
                onOk: opts.onOk,
                onCancel: opts.onCancel,
            });
        },
        [modal],
    );

    const del = useCallback(
        (opts: ConfirmOptions) => show('delete', opts),
        [show],
    );

    const warning = useCallback(
        (opts: ConfirmOptions) => show('warning', opts),
        [show],
    );

    const info = useCallback(
        (opts: ConfirmOptions) => show('info', opts),
        [show],
    );

    const publish = useCallback(
        (opts: ConfirmOptions) => show('publish', opts),
        [show],
    );

    const unbind = useCallback(
        (opts: ConfirmOptions) => show('unbind', opts),
        [show],
    );

    const batchDelete = useCallback(
        (opts: BatchDeleteOptions) => {
            const { count, recycleBin = true, content, ...rest } = opts;
            const defaultContent = recycleBin
                ? `确定将选中的 ${count} 项移入回收站吗？回收站保留 30 天后自动彻底删除，期间可手动恢复。`
                : `确定要彻底删除选中的 ${count} 项吗？此操作不可恢复。`;
            modal.confirm({
                title: rest.title ?? '批量删除确认',
                icon: <ExclamationCircleFilled style={{ color: '#E85D5D' }} />,
                content: content ?? defaultContent,
                okText: recycleBin ? '移入回收站' : '彻底删除',
                cancelText: rest.cancelText ?? '取消',
                okButtonProps: { danger: true, ...rest.okButtonProps },
                onOk: rest.onOk,
                onCancel: rest.onCancel,
            });
        },
        [modal],
    );

    return useMemo<ConfirmService>(
        () => ({ delete: del, warning, info, batchDelete, publish, unbind, raw: modal }),
        [del, warning, info, batchDelete, publish, unbind, modal],
    );
}

export default useConfirm;
