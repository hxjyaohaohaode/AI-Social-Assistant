/**
 * TaskInfoCard —— 任务详情页左栏：任务信息卡片（含编辑模式）
 *
 * 设计意图：
 *   - 非对称构图左栏主体，承载任务核心字段（标题/状态/优先级/截止/客户/描述/备注）
 *   - 编辑模式通过 Descriptions.Item 内联切换 Input/Select/TextArea
 *   - 底部"标记完成"按钮仅在未完成/未取消状态显示
 *
 * 从 task-detail.tsx 抽离以满足 ≤300 行约束。
 */
import React from 'react';
import { Card, Button, Input, Select, Tag, Typography, Space, Descriptions } from 'antd';
import Icon from '@/components/Icon';
import type { FollowupTask, UpdateFollowupTaskParams } from '@/types/customer-followup';
import { statusOptions, priorityOptions } from '../constants';

const { Text, Paragraph } = Typography;
const { TextArea } = Input;

export interface TaskInfoCardProps {
    task: FollowupTask;
    editing: boolean;
    editForm: UpdateFollowupTaskParams;
    onEditFormChange: (form: UpdateFollowupTaskParams) => void;
    onEdit: () => void;
    onCancelEdit: () => void;
    onSave: () => void;
    onComplete: () => void;
    onNavigateCustomer: (customerId: string) => void;
}

const TaskInfoCard: React.FC<TaskInfoCardProps> = ({
    task, editing, editForm, onEditFormChange,
    onEdit, onCancelEdit, onSave, onComplete, onNavigateCustomer,
}) => {
    const statusInfo = statusOptions.find((s) => s.value === task.status);
    const priorityInfo = priorityOptions.find((p) => p.value === task.priority);

    return (
        <Card
            style={{ borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)', marginBottom: 16 }}
            title={
                <Space>
                    <Icon name="FileText" size={14} />
                    <span>任务信息</span>
                </Space>
            }
            extra={
                !editing ? (
                    <Button size="small" icon={<Icon name="Edit" size={12} />} onClick={onEdit}>编辑</Button>
                ) : (
                    <Space>
                        <Button size="small" onClick={onCancelEdit}>取消</Button>
                        <Button size="small" type="primary" onClick={onSave}>保存</Button>
                    </Space>
                )
            }
        >
            <Descriptions column={2} size="small">
                <Descriptions.Item label="标题">
                    {editing ? (
                        <Input
                            value={editForm.title ?? ''}
                            onChange={(e) => onEditFormChange({ ...editForm, title: e.target.value })}
                        />
                    ) : (
                        <Text strong>{task.title}</Text>
                    )}
                </Descriptions.Item>
                <Descriptions.Item label="状态">
                    {editing ? (
                        <Select
                            value={editForm.status}
                            onChange={(v) => onEditFormChange({ ...editForm, status: v })}
                            style={{ width: 120 }}
                            options={statusOptions.map((s) => ({ value: s.value, label: s.label }))}
                        />
                    ) : (
                        <Tag color={statusInfo?.color}>{statusInfo?.label}</Tag>
                    )}
                </Descriptions.Item>
                <Descriptions.Item label="优先级">
                    {editing ? (
                        <Select
                            value={editForm.priority}
                            onChange={(v) => onEditFormChange({ ...editForm, priority: v })}
                            style={{ width: 100 }}
                            options={priorityOptions}
                        />
                    ) : (
                        <Tag color={priorityInfo?.color ?? '#8E8D89'}>
                            {priorityInfo?.label ?? '中'}
                        </Tag>
                    )}
                </Descriptions.Item>
                <Descriptions.Item label="截止时间">
                    <Text type="secondary">{task.dueDate ? new Date(task.dueDate).toLocaleString('zh-CN') : '未设置'}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="客户 ID" span={2}>
                    {task.customerId ? (
                        <a onClick={() => onNavigateCustomer(task.customerId as string)}>
                            {task.customerId.slice(0, 8)}...
                        </a>
                    ) : (
                        <Text type="secondary">无关联客户</Text>
                    )}
                </Descriptions.Item>
                <Descriptions.Item label="描述" span={2}>
                    {editing ? (
                        <TextArea
                            rows={2}
                            value={editForm.description ?? ''}
                            onChange={(e) => onEditFormChange({ ...editForm, description: e.target.value })}
                        />
                    ) : (
                        <Paragraph style={{ marginBottom: 0 }}>{task.description || '无描述'}</Paragraph>
                    )}
                </Descriptions.Item>
                <Descriptions.Item label="备注" span={2}>
                    {editing ? (
                        <TextArea
                            rows={2}
                            value={editForm.notes ?? ''}
                            onChange={(e) => onEditFormChange({ ...editForm, notes: e.target.value })}
                        />
                    ) : (
                        <Text type="secondary">{task.notes || '无'}</Text>
                    )}
                </Descriptions.Item>
            </Descriptions>

            {task.status !== 'completed' && task.status !== 'cancelled' && (
                <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid #E8E7E3' }}>
                    <Button type="primary" icon={<Icon name="Check" size={14} />} onClick={onComplete}>
                        标记完成
                    </Button>
                </div>
            )}
        </Card>
    );
};

export default TaskInfoCard;
