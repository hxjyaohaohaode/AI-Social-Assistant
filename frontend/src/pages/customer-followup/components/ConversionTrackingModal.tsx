import React from 'react';
import { Modal, Input, Select, Typography, Space } from 'antd';
import Icon from '@/components/Icon';
import type { TrackConversionParams } from '@/types/customer-followup';

const { Text } = Typography;
const { TextArea } = Input;

/** 转化阶段可选项（与 TrackConversionParams.stage 字面量类型一致，不含 lead） */
type ConversionStage = 'contacted' | 'interested' | 'converted' | 'churned';

/**
 * 转化追踪 Modal（从 customer-detail.tsx 抽离）
 *
 * 设计规范合规：
 * - 表单字段使用浅色基底
 * - Lucide SVG 图标
 */
const ConversionTrackingModal: React.FC<{
    open: boolean;
    form: TrackConversionParams;
    onFormChange: (patch: Partial<TrackConversionParams>) => void;
    onOk: () => void;
    onCancel: () => void;
    submitting: boolean;
}> = ({ open, form, onFormChange, onOk, onCancel, submitting }) => {
    return (
        <Modal
            title={<Space><Icon name="TrendingUp" size={14} /><span>更新转化阶段</span></Space>}
            open={open}
            onOk={onOk}
            onCancel={onCancel}
            okText="确认更新"
            cancelText="取消"
            confirmLoading={submitting}
        >
            <Space direction="vertical" size={12} style={{ width: '100%', marginTop: 12 }}>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>转化阶段</Text>
                    <Select
                        value={form.stage}
                        onChange={(v: ConversionStage) => onFormChange({ stage: v })}
                        style={{ width: '100%' }}
                        options={[
                            { value: 'contacted', label: '已联系' },
                            { value: 'interested', label: '有意向' },
                            { value: 'converted', label: '已转化' },
                            { value: 'churned', label: '已流失' },
                        ]}
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>转化金额（元，可选）</Text>
                    <Input
                        value={form.amount ?? ''}
                        onChange={(e) => onFormChange({ amount: e.target.value })}
                        placeholder="如：199.00"
                    />
                </div>
                <div>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 4, fontSize: 12 }}>备注</Text>
                    <TextArea
                        rows={2}
                        value={form.note ?? ''}
                        onChange={(e) => onFormChange({ note: e.target.value })}
                        placeholder="转化关键信息..."
                    />
                </div>
            </Space>
        </Modal>
    );
};

export default ConversionTrackingModal;
