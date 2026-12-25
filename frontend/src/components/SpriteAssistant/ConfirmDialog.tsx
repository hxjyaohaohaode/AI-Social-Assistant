import React from 'react';

/**
 * 任务15：信任等级 - 每次确认对话框
 *
 * 设计意图：对于"每次确认"级别的操作（如删除数据/发布内容/支付），
 * 必须弹出此对话框由用户明确确认后才能执行。
 *
 * 视觉：纸张质感（规范 4.7），无边框（规范 7.1）
 */
interface ConfirmDialogProps {
    title: string;
    description: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void;
    onCancel: () => void;
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
    title,
    description,
    confirmText = '确认执行',
    cancelText = '取消',
    onConfirm,
    onCancel,
}) => {
    return (
        <div
            className="sprite-confirm-mask"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sprite-confirm-title"
            onClick={(e) => {
                if (e.target === e.currentTarget) onCancel();
            }}
        >
            <div className="sprite-confirm-dialog">
                <div id="sprite-confirm-title" className="sprite-confirm-title">
                    {title}
                </div>
                <div className="sprite-confirm-desc">{description}</div>
                <div className="sprite-confirm-actions">
                    <button
                        type="button"
                        className="sprite-pending-action-btn is-cancel"
                        onClick={onCancel}
                    >
                        {cancelText}
                    </button>
                    <button
                        type="button"
                        className="sprite-pending-action-btn"
                        onClick={onConfirm}
                    >
                        {confirmText}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ConfirmDialog;
