import React from 'react';
import { Modal, Tabs } from 'antd';
import ManualAddForm from './accountAdd/ManualAddForm';
import OAuthBindPanel from './accountAdd/OAuthBindPanel';
import type { AccountAddModalProps } from './accountAdd/constants';

/**
 * 账号绑定模态框（入口组件）。
 *
 * 仅负责 Modal 容器与 Tabs 切换，实际内容由两个子组件承担：
 * - 「平台授权绑定（推荐）」：OAuthBindPanel，走 OAuth 或 Cookie 降级绑定
 * - 「手动添加」：ManualAddForm，快速录入已知平台用户 ID
 *
 * 拆分背景：原文件 420 行，超过设计规范要求的 ≤300 行。
 * 拆分后主文件仅保留组合逻辑，子模块位于 ./accountAdd/ 目录下。
 */
const AccountAddModal: React.FC<AccountAddModalProps> = ({ open, onClose, onSuccess }) => {
  return (
    <Modal
      title="绑定账号"
      open={open}
      onCancel={onClose}
      footer={null}
      width={560}
      destroyOnHidden
    >
      <Tabs
        items={[
          {
            key: 'oauth',
            label: '平台授权绑定（推荐）',
            children: <OAuthBindPanel open={open} onClose={onClose} onSuccess={onSuccess} />,
          },
          {
            key: 'manual',
            label: '手动添加',
            children: <ManualAddForm onSuccess={onSuccess} onClose={onClose} />,
          },
        ]}
      />
    </Modal>
  );
};

export default AccountAddModal;
