import React, { useEffect, useState } from 'react';
import { App, Modal, Form, Input, InputNumber, Select } from 'antd';
import { updateAccount, getGroups } from '@/services/matrix';
import type { PlatformAccount, AccountGroup } from '@/types/account';

interface AccountEditModalProps {
  open: boolean;
  account: PlatformAccount | null;
  onClose: () => void;
  onSuccess: () => void;
}

const AccountEditModal: React.FC<AccountEditModalProps> = ({ open, account, onClose, onSuccess }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [loading, setLoading] = React.useState(false);
  // 修复2：加载分组列表供编辑表单选择 groupId
  const [groups, setGroups] = useState<AccountGroup[]>([]);

  useEffect(() => {
    if (open && account) {
      form.setFieldsValue({
        displayName: account.displayName || '',
        platformUsername: account.platformUsername || '',
        followerCount: account.followerCount || undefined,
        avatarUrl: account.avatarUrl || '',
        groupId: account.groupId || undefined,
      });
    }
  }, [open, account, form]);

  // 拉取分组列表（模态框打开时加载）
  useEffect(() => {
    if (open) {
      getGroups()
        .then((res) => {
          setGroups(res.data?.items ?? []);
        })
        .catch(() => {
          setGroups([]);
        });
    }
  }, [open]);

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      setLoading(true);
      await updateAccount(account!.id, values);
      message.success('账号信息更新成功');
      onSuccess();
      onClose();
    } catch (error) {
      if (error && typeof error === 'object' && 'errorFields' in error) return;
      message.error('更新失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title="编辑账号信息"
      open={open}
      onCancel={onClose}
      onOk={handleSubmit}
      confirmLoading={loading}
      okText="保存"
      cancelText="取消"
      destroyOnHidden
    >
      <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
        <Form.Item name="displayName" label="账号昵称" rules={[{ required: true, message: '请输入账号昵称' }]}>
          <Input placeholder="输入账号显示名称" />
        </Form.Item>
        <Form.Item name="platformUsername" label="平台用户名">
          <Input placeholder="平台端用户名（如 @账号ID）" />
        </Form.Item>
        <Form.Item name="followerCount" label="粉丝数">
          <InputNumber min={0} style={{ width: '100%' }} placeholder="手动填写粉丝数" />
        </Form.Item>
        <Form.Item name="avatarUrl" label="头像URL">
          <Input placeholder="头像图片链接" />
        </Form.Item>
        {/* 修复2：新增分组选择，支持将账号分配到分组 */}
        <Form.Item name="groupId" label="所属分组">
          <Select
            allowClear
            placeholder="选择账号所属分组（可选）"
            options={groups.map((g) => ({ value: g.id, label: g.name }))}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default AccountEditModal;
