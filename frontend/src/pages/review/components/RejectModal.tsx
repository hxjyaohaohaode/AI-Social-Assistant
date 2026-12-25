import React, { useEffect, useState } from 'react';
import { Modal, Input, Select, Form, Typography, Space, Tag } from 'antd';
import { WarningOutlined } from '@ant-design/icons';
import type { ReviewStage } from '@/types/closed-loop';

const { TextArea } = Input;
const { Text } = Typography;

/**
 * 驳回原因预设选项
 * 覆盖内容、平台合规、品牌调性、技术质量四个维度
 */
const REJECT_REASON_OPTIONS = [
  { value: 'content_quality', label: '内容质量不达标' },
  { value: 'platform_violation', label: '违反平台规则' },
  { value: 'brand_mismatch', label: '与品牌调性不符' },
  { value: 'technical_issue', label: '技术质量问题（画质/音质）' },
  { value: 'low_differentiation', label: '差异化不足' },
  { value: 'inappropriate_content', label: '内容不当（敏感/违规）' },
  { value: 'timing_conflict', label: '发布时机冲突' },
  { value: 'other', label: '其他原因' },
];

interface RejectModalProps {
  open: boolean;
  /** 当前驳回的审核阶段 */
  stage?: ReviewStage;
  /** 内容标题（用于显示） */
  contentTitle?: string;
  onCancel: () => void;
  onConfirm: (data: { rejectReason: string; comment: string }) => void;
  /** 提交中状态 */
  loading?: boolean;
}

/**
 * Task 16.3: 审核驳回原因 Modal
 *
 * 设计意图：
 *   驳回时必须填写驳回原因分类 + 详细说明，确保创作者能据此修改。
 *   - 驳回原因：预设 8 项分类 + 其他
 *   - 详细说明：至少 10 字，提供具体修改建议
 *
 * 设计规范合规：
 *   - 无 emoji：使用 WarningOutlined 图标
 *   - 情感化设计：标题用"驳回此内容"而非"错误"，温和表达
 *   - 可访问性：所有控件附带 label
 */
const RejectModal: React.FC<RejectModalProps> = ({
  open,
  stage,
  contentTitle,
  onCancel,
  onConfirm,
  loading,
}) => {
  const [form] = Form.useForm();
  const [rejectReason, setRejectReason] = useState<string>('');
  const [comment, setComment] = useState<string>('');

  /**
   * Modal 打开时重置表单
   */
  useEffect(() => {
    if (open) {
      form.resetFields();
      setRejectReason('');
      setComment('');
    }
  }, [open, form]);

  const stageLabels: Record<ReviewStage, string> = {
    first: '初审',
    second: '复审',
    final: '终审',
  };

  const handleConfirm = () => {
    if (!rejectReason) {
      form.validateFields(['rejectReason']);
      return;
    }
    if (comment.trim().length < 10) {
      form.validateFields(['comment']);
      return;
    }
    onConfirm({ rejectReason, comment: comment.trim() });
  };

  return (
    <Modal
      open={open}
      title={
        <Space>
          <WarningOutlined style={{ color: 'var(--accent-coral, #C73E3E)' }} />
          <span>驳回此内容</span>
          {stage && <Tag color="red">{stageLabels[stage]}阶段</Tag>}
        </Space>
      }
      onCancel={onCancel}
      onOk={handleConfirm}
      okText="确认驳回"
      cancelText="取消"
      okButtonProps={{ danger: true, loading }}
      destroyOnClose
    >
      <Form form={form} layout="vertical" preserve={false}>
        {contentTitle && (
          <div style={{ marginBottom: 12, padding: 8, background: 'var(--bg-elevated, rgba(0,0,0,0.02))', borderRadius: 6 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>驳回内容：</Text>
            <Text strong style={{ marginLeft: 4 }}>{contentTitle}</Text>
          </div>
        )}

        <Form.Item
          name="rejectReason"
          label="驳回原因"
          rules={[{ required: true, message: '请选择驳回原因' }]}
        >
          <Select
            value={rejectReason}
            onChange={setRejectReason}
            options={REJECT_REASON_OPTIONS}
            placeholder="选择驳回原因分类"
          />
        </Form.Item>

        <Form.Item
          name="comment"
          label="详细说明 / 修改建议"
          rules={[
            { required: true, message: '请填写详细说明' },
            { min: 10, message: '至少 10 字，确保创作者能据此修改' },
          ]}
          extra={
            <Text type="secondary" style={{ fontSize: 11 }}>
              请提供具体修改建议，帮助创作者改进内容
            </Text>
          }
        >
          <TextArea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={4}
            maxLength={500}
            showCount
            placeholder="例如：开头 3 秒未抓住注意力，建议用疑问句开头；中段节奏过慢，建议压缩 5 秒..."
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default RejectModal;
