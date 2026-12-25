/**
 * BatchToolbar —— 批量操作工具栏（任务2 通用组件）
 *
 * 设计依据：
 *   - 第六章 6.2 Spring 物理动画：进入/退出 cubic-bezier 模拟
 *   - 第六章 6.3 微交互：100ms 内响应、悬停态反馈
 *   - 第七章 7.1 无边框设计：通过留白与背景色差异定义边界
 *   - 第四章 4.2 玻璃质感：亚克力背景 + 微弱模糊
 *
 * 使用方式：
 *   <BatchToolbar
 *     selectedCount={selectedIds.length}
 *     onCancel={() => setSelectedIds([])}
 *     actions={[
 *       { key: 'publish', label: '批量发布', icon: <UploadOutlined />, onClick: handleBatchPublish },
 *       { key: 'tag', label: '批量打标签', icon: <TagOutlined />, onClick: handleBatchTag },
 *       { key: 'export', label: '导出', icon: <DownloadOutlined />, onClick: handleBatchExport },
 *       { key: 'delete', label: '批量删除', danger: true, onClick: handleBatchDelete },
 *     ]}
 *   />
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Button, Space } from 'antd';
import './BatchToolbar.less';

export interface BatchAction {
    /** 唯一 key */
    key: string;
    /** 显示文本 */
    label: string;
    /** 图标节点（可选，推荐使用 Ant Design Icon） */
    icon?: React.ReactNode;
    /** 点击回调 */
    onClick: () => void;
    /** 是否危险操作（影响配色：danger=true 显示珊瑚红） */
    danger?: boolean;
    /** 是否禁用 */
    disabled?: boolean;
    /** Tooltip 描述（可选） */
    tooltip?: string;
}

export interface BatchToolbarProps {
    /** 当前已选中的数量（为 0 时不渲染） */
    selectedCount: number;
    /** 取消选择回调 */
    onCancel: () => void;
    /** 操作按钮列表 */
    actions: BatchAction[];
    /** 附加的标题文案（默认「已选 N 项」） */
    titleTemplate?: (count: number) => string;
}

const defaultTitle = (count: number): string => `已选 ${count} 项`;

const BatchToolbar: React.FC<BatchToolbarProps> = ({
    selectedCount,
    onCancel,
    actions,
    titleTemplate = defaultTitle,
}) => {
    return (
        <AnimatePresence>
            {selectedCount > 0 && (
                <motion.div
                    className="batch-toolbar"
                    initial={{ opacity: 0, y: 16, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.98 }}
                    transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    role="toolbar"
                    aria-label="批量操作工具栏"
                >
                    <div className="batch-toolbar__info">
                        <button
                            type="button"
                            className="batch-toolbar__cancel"
                            onClick={onCancel}
                            aria-label="取消选择"
                        >
                            ×
                        </button>
                        <span className="batch-toolbar__count">
                            {titleTemplate(selectedCount)}
                        </span>
                    </div>
                    <Space size={8} wrap>
                        {actions.map((action) => (
                            <Button
                                key={action.key}
                                size="small"
                                danger={action.danger}
                                disabled={action.disabled}
                                icon={action.icon}
                                onClick={action.onClick}
                                title={action.tooltip}
                            >
                                {action.label}
                            </Button>
                        ))}
                    </Space>
                </motion.div>
            )}
        </AnimatePresence>
    );
};

export default BatchToolbar;
