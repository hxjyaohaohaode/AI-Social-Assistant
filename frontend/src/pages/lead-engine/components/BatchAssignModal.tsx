import React from 'react';
import { Modal, Select } from 'antd';

interface BatchAssignModalProps {
  open: boolean;
  submitting: boolean;
  selectedCount: number;
  value: string;
  options: Array<{ label: string; value: string }>;
  onChange: (value: string) => void;
  onOk: () => void;
  onCancel: () => void;
}

/**
 * 批量分配销售人员弹窗。
 * 从 lead-engine/index.tsx 抽离以减少主文件长度。
 */
const BatchAssignModal: React.FC<BatchAssignModalProps> = ({
  open,
  submitting,
  selectedCount,
  value,
  options,
  onChange,
  onOk,
  onCancel,
}) => {
  return (
    <Modal
      title="批量分配销售人员"
      open={open}
      onOk={onOk}
      onCancel={onCancel}
      confirmLoading={submitting}
      okText="确认分配"
      cancelText="取消"
    >
      <p style={{ color: 'var(--text-secondary, #6B6A66)', marginBottom: 12 }}>
        将为选中的 <strong>{selectedCount}</strong> 条线索分配销售人员：
      </p>
      <Select
        value={value}
        onChange={onChange}
        options={options}
        style={{ width: '100%' }}
        placeholder="选择分配方式"
      />
    </Modal>
  );
};

export default BatchAssignModal;
