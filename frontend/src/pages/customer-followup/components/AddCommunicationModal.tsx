/**
 * AddCommunicationModal —— 添加沟通记录 Modal
 *
 * 设计意图：
 *   - 表单字段：沟通渠道 / 方向 / 内容 / 是否 AI 生成
 *   - 与 ConversionTrackingModal 同构（受控表单：form + onFormChange patch）
 *   - 浅色基底 + Lucide SVG 图标（规范 2.1 + 5.2）
 *   - 渠道选项来自 constants.channelConfig，保证命名统一
 *
 * 从 customer-detail.tsx 抽离以满足 ≤300 行约束。
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { Modal, Input, Select, Switch, Typography, Space } from 'antd';
import Icon from '@/components/Icon';
import type {
    AddCommunicationParams,
    CommunicationChannel,
    CommunicationDirection,
} from '@/types/customer-followup';
import { channelConfig } from '../constants';

const { Text } = Typography;
const { TextArea } = Input;

export interface AddCommunicationModalProps {
    open: boolean;
    form: AddCommunicationParams;
    onFormChange: (patch: Partial<AddCommunicationParams>) => void;
    onOk: () => void;
    onCancel: () => void;
    submitting: boolean;
}

/** 沟通渠道选项（基于 channelConfig 派生，保证与常量同步） */
const channelOptions = (Object.keys(channelConfig) as CommunicationChannel[]).map((key) => ({
    value: key,
    label: channelConfig[key].label,
}));

/** 沟通方向选项 */
const directionOptions: { value: CommunicationDirection; label: string }[] = [
    { value: 'outbound', label: '呼出（主动联系）' },
    { value: 'inbound', label: '呼入（客户来询）' },
];

const AddCommunicationModal: React.FC<AddCommunicationModalProps> = ({
    open,
    form,
    onFormChange,
    onOk,
    onCancel,
    submitting,
}) => {
    return (
        <Modal
            title={
                <Space>
                    <Icon name="MessageSquare" size={14} />
                    <span>添加沟通记录</span>
                </Space>
            }
            open={open}
            onOk={onOk}
            onCancel={onCancel}
            okText="保存记录"
            cancelText="取消"
            confirmLoading={submitting}
        >
            <Space direction="vertical" size={12} style={{ width: '100%', marginTop: 12 }}>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>
                        沟通渠道
                    </Text>
                    <Select
                        value={form.channel}
                        onChange={(v: CommunicationChannel) => onFormChange({ channel: v })}
                        style={{ width: '100%' }}
                        options={channelOptions}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>
                        方向
                    </Text>
                    <Select
                        value={form.direction}
                        onChange={(v: CommunicationDirection) => onFormChange({ direction: v })}
                        style={{ width: '100%' }}
                        options={directionOptions}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>
                        沟通内容
                    </Text>
                    <TextArea
                        rows={4}
                        value={form.content}
                        onChange={(e) => onFormChange({ content: e.target.value })}
                        placeholder="记录本次沟通的关键内容、客户反馈、下一步动作..."
                    />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Space>
                        <Icon name="Sparkles" size={12} />
                        <Text style={{ fontSize: 13 }}>AI 生成话术</Text>
                    </Space>
                    <Switch
                        checked={!!form.aiGenerated}
                        onChange={(checked: boolean) => onFormChange({ aiGenerated: checked })}
                    />
                </div>
            </Space>
        </Modal>
    );
};

export default AddCommunicationModal;
