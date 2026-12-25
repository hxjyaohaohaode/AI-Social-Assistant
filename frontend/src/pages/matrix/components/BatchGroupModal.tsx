import React from 'react';
import { Modal, Select } from 'antd';
import type { AccountGroup } from '@/types/account';

interface BatchGroupModalProps {
  open: boolean;
  submitting: boolean;
  selectedCount: number;
  groups: AccountGroup[];
  targetGroupId?: string;
  onTargetGroupChange: (value: string) => void;
  onOk: () => void;
  onCancel: () => void;
}

/**
 * 批量分配账号到分组弹窗。
 * 从 accounts.tsx 抽离以减少主文件长度。
 */
const BatchGroupModal: React.FC<BatchGroupModalProps> = ({
  open,
  submitting,
  selectedCount,
  groups,
  targetGroupId,
  onTargetGroupChange,
  onOk,
  onCancel,
}) => {
  return (
    <Modal
      title="批量分配账号到分组"
      open={open}
      onOk={onOk}
      onCancel={onCancel}
      confirmLoading={submitting}
      okText="确认分配"
      cancelText="取消"
    >
      <p style={{ color: 'var(--text-secondary, #6B6A66)', marginBottom: 12 }}>
        将选中的 <strong>{selectedCount}</strong> 个账号分配到分组：
      </p>
      {groups.length === 0 ? (
        <p style={{ color: 'var(--text-tertiary, #8E8D89)', fontSize: 13 }}>
          暂无分组，请先到「账号分组」页面创建分组。
        </p>
      ) : (
        <Select
          value={targetGroupId}
          onChange={onTargetGroupChange}
          style={{ width: '100%' }}
          placeholder="选择目标分组"
          options={groups.map((g) => ({
            value: g.id,
            label: `${g.name}${g.accountCount !== undefined ? `（${g.accountCount} 项）` : ''}`,
          }))}
        />
      )}
    </Modal>
  );
};

export default BatchGroupModal;
