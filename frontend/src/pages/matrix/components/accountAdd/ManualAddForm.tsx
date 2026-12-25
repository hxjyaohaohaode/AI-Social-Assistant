import React, { useState } from 'react';
import { App, Form, Input, Select, Button, Alert } from 'antd';
import { createAccount } from '@/services/matrix';
import type { CreateAccountPayload } from '@/types/account';
import { platformOptions } from './constants';

interface ManualAddFormProps {
  /** 添加成功后回调（父组件用于刷新数据 + 关闭模态框） */
  onSuccess: () => void;
  /** 取消/关闭模态框回调 */
  onClose: () => void;
}

/**
 * 手动添加账号表单（"手动添加"标签页内容）。
 *
 * 独立子组件，从 AccountAddModal 拆分以控制主文件行数（设计规范要求 ≤300 行）。
 * 自包含表单实例与提交状态，不依赖父组件状态。
 *
 * 使用场景：用户已知平台用户 ID 时快速录入；无法自动获取数据与发布内容，
 * 建议用户优先使用 OAuth 授权绑定。
 */
const ManualAddForm: React.FC<ManualAddFormProps> = ({ onSuccess, onClose }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<CreateAccountPayload>();
  const [loading, setLoading] = useState(false);

  const handleManualAdd = async () => {
    try {
      const values = await form.validateFields();
      setLoading(true);
      await createAccount(values);
      message.success('账号添加成功');
      form.resetFields();
      onSuccess();
      onClose();
    } catch (error) {
      // 表单校验失败时 antd 会自动在字段下方提示，此处无需重复 message
      if (error && typeof error === 'object' && 'errorFields' in error) return;
      message.error('添加失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <Alert
        message="手动添加的账号无法自动获取数据和发布内容"
        description="建议使用平台授权绑定以获得完整功能"
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
      />
      <Form form={form} layout="vertical" onFinish={handleManualAdd}>
        <Form.Item name="platform" label="平台" rules={[{ required: true }]}>
          <Select options={platformOptions} />
        </Form.Item>
        <Form.Item name="displayName" label="账号昵称" rules={[{ required: true }]}>
          <Input placeholder="输入账号昵称" />
        </Form.Item>
        <Form.Item name="platformUserId" label="平台用户ID">
          <Input placeholder="平台分配的用户ID" />
        </Form.Item>
        <Form.Item>
          <Button type="primary" htmlType="submit" loading={loading} block>
            确认添加
          </Button>
        </Form.Item>
      </Form>
    </div>
  );
};

export default ManualAddForm;
