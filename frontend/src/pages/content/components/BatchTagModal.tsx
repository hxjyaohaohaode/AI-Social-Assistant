import React from 'react';
import { Modal, Input } from 'antd';

interface BatchTagModalProps {
  open: boolean;
  submitting: boolean;
  selectedCount: number;
  value: string;
  onChange: (value: string) => void;
  onOk: () => void;
  onCancel: () => void;
}

/**
 * 批量打标签弹窗。
 * 从 list.tsx 抽离以减少主文件长度。
 */
const BatchTagModal: React.FC<BatchTagModalProps> = ({
  open,
  submitting,
  selectedCount,
  value,
  onChange,
  onOk,
  onCancel,
}) => {
  return (
    <Modal
      title="批量打标签"
      open={open}
      onOk={onOk}
      onCancel={onCancel}
      confirmLoading={submitting}
      okText="确认添加"
      cancelText="取消"
    >
      <p style={{ color: 'var(--text-secondary, #6B6A66)', marginBottom: 12 }}>
        将为选中的 <strong>{selectedCount}</strong> 个内容添加以下标签（用逗号或空格分隔）：
      </p>
      <Input.TextArea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="例如：母婴, 育儿, 教程"
        autoSize={{ minRows: 3, maxRows: 6 }}
        autoFocus
      />
    </Modal>
  );
};

export default BatchTagModal;
