/**
 * TaskCard —— 客户跟进列表中的单任务卡片
 *
 * 设计意图：
 *   - 列表态轻量卡片：标题 + 状态/优先级 Tag + 截止时间 + 关联客户 + 描述
 *   - Spring 悬停反馈（translateY -2px + 阴影加深，规范 6.2/6.3）
 *   - 浅色基底 + 无边框（规范 2.1 + 7.1）
 *   - Lucide SVG 图标（规范 5.2）
 *
 * 从 index.tsx 抽离以满足 ≤300 行约束。
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useState } from 'react';
import { Card, Tag, Typography, Space } from 'antd';
import Icon from '@/components/Icon';
import type { FollowupTask } from '@/types/customer-followup';
import { statusConfig, priorityConfig } from '../constants';

const { Paragraph } = Typography;

export interface TaskCardProps {
    task: FollowupTask;
    onClick: () => void;
}

/** Spring 缓动：cubic-bezier(0.16, 1, 0.3, 1)，规范 6.2 */
const SPRING_EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
const SPRING_DURATION = '280ms';

const TaskCard: React.FC<TaskCardProps> = ({ task, onClick }) => {
    const [hovered, setHovered] = useState(false);
    const status = statusConfig[task.status];
    const priority = priorityConfig[task.priority];

    const formattedDue = task.dueDate
        ? new Date(task.dueDate).toLocaleDateString('zh-CN')
        : '未设置截止';

    const customerLabel = task.customerId
        ? `客户 ${task.customerId.slice(0, 8)}…`
        : '无关联客户';

    return (
        <Card
            onClick={onClick}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            style={{
                borderRadius: 12,
                border: 'none',
                marginBottom: 12,
                cursor: 'pointer',
                transform: hovered ? 'translateY(-2px)' : 'translateY(0)',
                boxShadow: hovered
                    ? '0 4px 12px rgba(26,26,30,0.08)'
                    : '0 1px 3px rgba(26,26,30,0.04)',
                transition: `transform ${SPRING_DURATION} ${SPRING_EASING}, box-shadow ${SPRING_DURATION} ${SPRING_EASING}`,
            }}
        >
            <Space size={6} style={{ marginBottom: 6 }}>
                <Tag color={status.color} style={{ borderRadius: 4, marginRight: 0 }}>
                    {status.label}
                </Tag>
                <Tag color={priority.color} style={{ borderRadius: 4, marginRight: 0 }}>
                    {priority.label}
                </Tag>
            </Space>

            <Paragraph strong ellipsis={{ rows: 1 }} style={{ marginBottom: 4 }}>
                {task.title}
            </Paragraph>

            <Space size={12} style={{ fontSize: 12, color: '#8E8D89' }}>
                <span>
                    <Icon name="Clock" size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                    {formattedDue}
                </span>
                <span>
                    <Icon name="User" size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                    {customerLabel}
                </span>
            </Space>

            {task.description && (
                <Paragraph
                    type="secondary"
                    ellipsis={{ rows: 1 }}
                    style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}
                >
                    {task.description}
                </Paragraph>
            )}
        </Card>
    );
};

export default TaskCard;
