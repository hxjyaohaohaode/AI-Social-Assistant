import React from 'react';
import { Check } from 'lucide-react';
import type { AssistantStep } from './types';

/**
 * 任务9：状态机可视化（内联步骤卡片）
 *
 * 设计意图：当助手执行多步骤任务时，在消息流中插入步骤卡片，
 * 让用户清晰感知执行进度。
 *
 * 视觉：
 * - 无边框（规范 7.1）
 * - 圆角 8px
 * - 极轻微半透明背景（3% 透明度）
 * - 当前步骤：主色 + 脉冲动画
 * - 已完成步骤：灰色 + 对勾图标
 * - 待执行步骤：浅灰 + 空心圆
 */
interface StepCardProps {
    steps: AssistantStep[];
}

const StepMarker: React.FC<{ status: AssistantStep['status'] }> = ({ status }) => {
    if (status === 'done') {
        return (
            <span className="sprite-step-marker is-done">
                <Check size={11} strokeWidth={2.5} />
            </span>
        );
    }
    if (status === 'active') {
        return <span className="sprite-step-marker is-active" />;
    }
    return <span className="sprite-step-marker is-pending" />;
};

const StepCard: React.FC<StepCardProps> = ({ steps }) => {
    if (!steps.length) return null;
    return (
        <div className="sprite-steps-card" role="list" aria-label="执行步骤">
            {steps.map((step) => (
                <div key={step.id} className="sprite-step-item" role="listitem">
                    <StepMarker status={step.status} />
                    <span className={`sprite-step-label is-${step.status}`}>{step.label}</span>
                </div>
            ))}
        </div>
    );
};

export default StepCard;
