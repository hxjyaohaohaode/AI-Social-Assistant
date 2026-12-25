import React from 'react';
import { Button, Space, Typography, Tooltip } from 'antd';
import Icon from '@/components/Icon';

const { Text } = Typography;

interface ReviewActionsProps {
    /** 通过审核 */
    onApprove: () => void;
    /** 打开回退弹窗 */
    onOpenRollback: () => void;
    /** 打回重生成 */
    onRegenerate: () => void;
    /** 操作进行中（禁用按钮） */
    loading: boolean;
    /** 是否有当前任务 */
    hasTask: boolean;
}

/**
 * 审核中心 — 底部固定操作栏
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 三个主按钮（通过/回退/打回重生成），微渐变背景 + Spring 动效
 *   2. 通过按钮为主色（靛青），回退为默认（中性），打回重生成为警告色（珊瑚）
 *   3. 快捷键提示位于底部小字（规范：显示快捷键提示）
 *   4. 玻璃质感悬浮工具栏（规范 4.2），backdropFilter 让下方内容隐约可见
 *
 * 信息来源：任务描述"底部固定操作栏：三个主按钮 + 显示快捷键提示"
 */
const ReviewActions: React.FC<ReviewActionsProps> = ({
    onApprove,
    onOpenRollback,
    onRegenerate,
    loading,
    hasTask,
}) => {
    return (
        <div
            style={{
                position: 'fixed',
                left: 'var(--app-sidebar-width, 240px)',
                right: 0,
                bottom: 0,
                padding: '12px 24px',
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(16px)',
                borderTop: '1px solid rgba(209, 208, 204, 0.25)',
                boxShadow: '0 -2px 8px rgba(26, 26, 30, 0.04)',
                zIndex: 100,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                animation: 'slideUp 0.4s var(--spring-heavy) both',
            }}
        >
            {/* 左侧：快捷键提示 */}
            <Space size={12} wrap>
                <Tooltip title="切换到上一个待审">
                    <Text type="secondary" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Kbd>←</Kbd> <Kbd>→</Kbd> 切换
                    </Text>
                </Tooltip>
                <Text type="secondary" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Kbd>1</Kbd> 通过
                </Text>
                <Text type="secondary" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Kbd>2</Kbd> 回退
                </Text>
                <Text type="secondary" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Kbd>3</Kbd> 重生成
                </Text>
                <Text type="secondary" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Kbd>Space</Kbd> 放大
                </Text>
            </Space>

            {/* 右侧：三个主按钮 */}
            <Space size={10}>
                <Button
                    size="large"
                    icon={<Icon name="RotateCcw" size={16} />}
                    onClick={onOpenRollback}
                    disabled={!hasTask || loading}
                    loading={loading}
                    style={{
                        borderRadius: 10,
                        background: 'rgba(245, 243, 239, 0.85)',
                        border: '1px solid rgba(209, 208, 204, 0.5)',
                    }}
                >
                    回退到环节
                </Button>
                <Button
                    size="large"
                    danger
                    icon={<Icon name="Refresh" size={16} />}
                    onClick={onRegenerate}
                    disabled={!hasTask || loading}
                    loading={loading}
                    style={{
                        borderRadius: 10,
                        background: 'linear-gradient(135deg, #E85D5D 0%, #C73E3E 100%)',
                        border: 'none',
                        color: '#FAF9F7',
                        boxShadow: '0 2px 6px rgba(199, 62, 62, 0.2)',
                    }}
                >
                    打回重生成
                </Button>
                <Button
                    size="large"
                    type="primary"
                    icon={<Icon name="Check" size={16} color="#FAF9F7" />}
                    onClick={onApprove}
                    disabled={!hasTask || loading}
                    loading={loading}
                    style={{
                        borderRadius: 10,
                        background: 'linear-gradient(135deg, #5B7FB5 0%, #4A6FA5 100%)',
                        border: 'none',
                        color: '#FAF9F7',
                        boxShadow: '0 2px 6px rgba(74, 111, 165, 0.3)',
                    }}
                >
                    通过审核
                </Button>
            </Space>
        </div>
    );
};

/** 键盘按键样式（小卡片） */
const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <span
        style={{
            display: 'inline-block',
            padding: '1px 6px',
            background: 'rgba(26, 26, 30, 0.06)',
            border: '1px solid rgba(26, 26, 30, 0.1)',
            borderRadius: 4,
            fontSize: 10,
            fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
            color: 'var(--text-secondary)',
            minWidth: 18,
            textAlign: 'center',
        }}
    >
        {children}
    </span>
);

export default ReviewActions;
