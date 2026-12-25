import React, { useState } from 'react';
import { App, Card, Button, Input, Select, DatePicker, Typography, Space } from 'antd';
import Icon from '@/components/Icon';
import { createFollowupTask } from '@/services/customer-followup';
import type { CreateFollowupTaskParams } from '@/types/customer-followup';

const { Text } = Typography;

/**
 * 新建任务抽屉表单（从 index.tsx 抽离）
 *
 * 设计规范合规：
 * - 玻璃质感卡片（固定定位 + 阴影）
 * - Lucide SVG 图标
 * - 表单字段使用浅色基底
 */
const CreateTaskForm: React.FC<{
    visible: boolean;
    onClose: () => void;
    onSuccess: () => void;
}> = ({ visible, onClose, onSuccess }) => {
    const { message } = App.useApp();
    const [form, setForm] = useState<CreateFollowupTaskParams>({
        title: '',
        priority: 'medium',
    });
    const [submitting, setSubmitting] = useState(false);

    const handleSubmit = async () => {
        if (!form.title?.trim()) {
            message.error('请填写任务标题');
            return;
        }
        setSubmitting(true);
        try {
            await createFollowupTask(form);
            message.success('任务已创建');
            setForm({ title: '', priority: 'medium' });
            onSuccess();
            onClose();
        } catch {
            message.error('创建失败');
        } finally {
            setSubmitting(false);
        }
    };

    if (!visible) return null;
    return (
        <Card
            style={{
                position: 'fixed', right: 24, top: 100, width: 360, zIndex: 100,
                borderRadius: 12, boxShadow: '0 8px 24px rgba(26,26,30,0.12)',
            }}
            title={<Space><Icon name="Plus" size={14} /><span>新建跟进任务</span></Space>}
            extra={<a onClick={onClose}><Icon name="Close" size={14} /></a>}
        >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>任务标题</Text>
                    <Input
                        value={form.title}
                        onChange={(e) => setForm({ ...form, title: e.target.value })}
                        placeholder="例：与客户A确认产品方案"
                        maxLength={100}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>任务描述</Text>
                    <Input.TextArea
                        rows={2}
                        value={form.description ?? ''}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                        placeholder="跟进要点、客户痛点等"
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>截止时间</Text>
                    <DatePicker
                        showTime
                        style={{ width: '100%' }}
                        onChange={(_v, ds) => setForm({ ...form, dueDate: ds as string })}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>优先级</Text>
                    <Select
                        value={form.priority}
                        onChange={(v) => setForm({ ...form, priority: v })}
                        style={{ width: '100%' }}
                        options={[
                            { value: 'low', label: '低' },
                            { value: 'medium', label: '中' },
                            { value: 'high', label: '高' },
                            { value: 'urgent', label: '紧急' },
                        ]}
                    />
                </div>
                <Button type="primary" block loading={submitting} onClick={handleSubmit}>
                    创建任务
                </Button>
            </Space>
        </Card>
    );
};

export default CreateTaskForm;
