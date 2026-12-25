import React, { useState } from 'react';
import { App, Card, Form, Input, Button, Avatar, Upload, Spin } from 'antd';
import { UserOutlined, UploadOutlined } from '@ant-design/icons';
import type { UploadChangeParam, UploadFile } from 'antd/es/upload';
import { useAuthStore } from '@/store/useAuthStore';
import { updateProfile } from '@/services/auth';
import { uploadAsset } from '@/services/assets';

const ProfileSettingsPage: React.FC = () => {
  const { message } = App.useApp();
  const { user, setUser } = useAuthStore();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(user?.avatarUrl || user?.avatar);

  const handleAvatarUpload = async (info: UploadChangeParam<UploadFile>) => {
    const file = info.file.originFileObj || info.file as unknown as File;
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
      setLoading(true);
      const result = await uploadAsset(formData);
      const url = result.data.url;
      setAvatarUrl(url);
      message.success('头像上传成功');
    } catch {
      message.error('头像上传失败');
    } finally {
      setLoading(false);
    }
  };

  const onFinish = async (values: { displayName: string; email: string; department: string }) => {
    setLoading(true);
    try {
      const updateData: { displayName?: string; email?: string; avatarUrl?: string; department?: string } = {
        displayName: values.displayName,
        email: values.email,
        department: values.department,
        avatarUrl,
      };
      const result = await updateProfile(updateData);
      setUser(result.data);
      message.success('个人信息更新成功');
    } catch {
      message.error('更新失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  const currentAvatar = avatarUrl || user?.avatarUrl || user?.avatar;

  return (
    <div className="page-container">
      <Spin spinning={loading}>
        <Card
          title={<span className="title-fade-in">个人设置</span>}
          style={{ maxWidth: 600 }}
        >
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            <Avatar
              size={80}
              icon={React.createElement(UserOutlined)}
              src={currentAvatar}
            />
            <div style={{ marginTop: 8 }}>
              <Upload
                showUploadList={false}
                beforeUpload={() => false}
                onChange={handleAvatarUpload}
                accept="image/*"
              >
                <Button size="small" icon={React.createElement(UploadOutlined)}>
                  更换头像
                </Button>
              </Upload>
            </div>
          </div>
          <Form
            form={form}
            layout="vertical"
            onFinish={onFinish}
            initialValues={{
              displayName: user?.displayName || '',
              email: user?.email || '',
              department: user?.department || '',
            }}
          >
            <Form.Item
              name="displayName"
              label="显示名称"
              rules={[{ required: true, message: '请输入显示名称' }]}
            >
              <Input placeholder="请输入显示名称" />
            </Form.Item>
            <Form.Item
              name="email"
              label="邮箱"
              rules={[
                { required: true, message: '请输入邮箱' },
                { type: 'email', message: '请输入有效邮箱' },
              ]}
            >
              <Input placeholder="请输入邮箱" />
            </Form.Item>
            <Form.Item name="department" label="部门">
              <Input placeholder="请输入所属部门" />
            </Form.Item>
            <Form.Item>
              <Button type="primary" htmlType="submit" loading={loading}>
                保存修改
              </Button>
            </Form.Item>
          </Form>
        </Card>
      </Spin>
    </div>
  );
};

export default ProfileSettingsPage;
