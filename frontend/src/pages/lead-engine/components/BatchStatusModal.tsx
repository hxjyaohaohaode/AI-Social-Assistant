import React from 'react';
import { Modal, Select } from 'antd';
import type { LeadStatus } from '@/types/leads';
import { STATUS_FILTER_OPTIONS } from '../constants';

interface BatchStatusModalProps {
  open: boolean;
  submitting: boolean;
  selectedCount: number;
  value: LeadStatus | '';
  onChange: (value: LeadStatus) => void;
  onOk: () => void;
  onCancel: () => void;
}

/**
 * 批量变更线索状态弹窗。
 * 从 lead-engine/index.tsx 抽离以减少主文件长度。
 */
const BatchStatusModal: React.FC<BatchStatusModalProps> = ({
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
      title="批量变更线索状态"
      open={open}
      onOk={onOk}
      onCancel={onCancel}
      confirmLoading={submitting}
      okText="确认变更"
      cancelText="取消"
    >
      <p style={{ color: 'var(--text-secondary, #6B6A66)', marginBottom: 12 }}>
        将选中的 <strong>{selectedCount}</strong> 条线索状态变更为：
      </p>
      <Select
        value={value}
        onChange={(v) => onChange(v as LeadStatus)}
        options={STATUS_FILTER_OPTIONS}
        style={{ width: '100%' }}
        placeholder="选择目标状态"
      />
    </Modal>
  );
};

export default BatchStatusModal;
