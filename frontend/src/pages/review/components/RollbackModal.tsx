import React, { useEffect, useState } from 'react';
import { Modal, Input, Select, Form, Typography, Space, Tag } from 'antd';
import Icon from '@/components/Icon';

const { TextArea } = Input;
const { Text } = Typography;

interface RollbackModalProps {
  open: boolean;
  /** 内容标题（用于显示） */
  contentTitle?: string;
  onCancel: () => void;
  /** 确认回退：传入目标环节 + 原因 */
  onConfirm: (data: {
    rollbackStage: 'topic' | 'creation' | 'platform_adaptation';
    reason: string;
  }) => void;
  /** 提交中状态 */
  loading?: boolean;
}

/** 回退环节选项（覆盖创作链路的三个核心环节） */
const ROLLBACK_STAGE_OPTIONS: Array<{
  value: 'topic' | 'creation' | 'platform_adaptation';
  label: string;
  description: string;
}> = [
  {
    value: 'topic',
    label: '选题环节',
    description: '回到选题规划，重新确定方向与切入角度',
  },
  {
    value: 'creation',
    label: '创作环节',
    description: '回到内容创作，重新生成文案/视频/图片',
  },
  {
    value: 'platform_adaptation',
    label: '平台适配环节',
    description: '回到平台适配，针对具体平台重新调整格式与文案',
  },
];

/**
 * 审核中心 — 回退到环节 Modal
 *
 * 设计意图：
 *   1. 用于"回退到环节"操作，让审核员选择具体回退的环节并填写原因
 *   2. 三个环节选项覆盖完整创作链路（选题/创作/平台适配）
 *   3. 强制填写回退原因（至少 10 字），确保创作者能据此修改
 *   4. 与 RejectModal 区分：RejectModal 用于直接驳回，RollbackModal 用于流程回退
 *
 * 信息来源：任务描述"回退到[选题/创作/平台适配]具体环节，并填写回退原因"
 */
const RollbackModal: React.FC<RollbackModalProps> = ({
  open,
  contentTitle,
  onCancel,
  onConfirm,
  loading,
}) => {
  const [form] = Form.useForm();
  const [rollbackStage, setRollbackStage] = useState<
    'topic' | 'creation' | 'platform_adaptation' | undefined
  >(undefined);
  const [reason, setReason] = useState<string>('');

  /** Modal 打开时重置表单 */
  useEffect(() => {
    if (open) {
      form.resetFields();
      setRollbackStage(undefined);
      setReason('');
    }
  }, [open, form]);

  const handleConfirm = () => {
    if (!rollbackStage) {
      form.validateFields(['rollbackStage']);
      return;
    }
    if (reason.trim().length < 10) {
      form.validateFields(['reason']);
      return;
    }
    onConfirm({ rollbackStage, reason: reason.trim() });
  };

  return (
    <Modal
      open={open}
      title={
        <Space>
          <Icon name="RotateCcw" size={18} color="#D4A574" />
          <span>回退到环节</span>
        </Space>
      }
      onCancel={onCancel}
      onOk={handleConfirm}
      okText="确认回退"
      cancelText="取消"
      okButtonProps={{ loading }}
      destroyOnClose
    >
      <Form form={form} layout="vertical" preserve={false}>
        {contentTitle && (
          <div
            style={{
              marginBottom: 12,
              padding: 10,
              background: 'rgba(212, 165, 116, 0.06)',
              borderRadius: 6,
            }}
          >
            <Text type="secondary" style={{ fontSize: 12 }}>
              回退内容：
            </Text>
            <Text strong style={{ marginLeft: 4 }}>
              {contentTitle}
            </Text>
          </div>
        )}

        <Form.Item
          name="rollbackStage"
          label="回退到哪个环节"
          rules={[{ required: true, message: '请选择回退环节' }]}
        >
          <Select
            value={rollbackStage}
            onChange={setRollbackStage}
            placeholder="选择回退目标环节"
            optionLabelProp="label"
          >
            {ROLLBACK_STAGE_OPTIONS.map((opt) => (
              <Select.Option key={opt.value} value={opt.value} label={opt.label}>
                <div style={{ padding: '4px 0' }}>
                  <Space size={6} align="center">
                    <Tag
                      style={{
                        margin: 0,
                        background: 'rgba(212, 165, 116, 0.12)',
                        border: 'none',
                        color: '#8B6210',
                      }}
                    >
                      {opt.label}
                    </Tag>
                  </Space>
                  <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
                    {opt.description}
                  </div>
                </div>
              </Select.Option>
            ))}
          </Select>
        </Form.Item>

        <Form.Item
          name="reason"
          label="回退原因 / 修改建议"
          rules={[
            { required: true, message: '请填写回退原因' },
            { min: 10, message: '至少 10 字，确保创作者能据此修改' },
          ]}
          extra={
            <Text type="secondary" style={{ fontSize: 11 }}>
              提供具体修改建议，帮助创作者在对应环节改进
            </Text>
          }
        >
          <TextArea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            maxLength={500}
            showCount
            placeholder="例如：选题方向偏离用户痛点，建议从「效率提升」角度重新切入；创作部分节奏过慢，建议压缩开场..."
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default RollbackModal;
