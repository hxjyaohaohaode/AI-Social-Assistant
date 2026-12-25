import React, { useState } from 'react';
import { App, Modal, Form, Input, Button, Result, Space } from 'antd';
import { ReloadOutlined, CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons';
import { checkCookieStatus, updateAccountCookie } from '@/services/matrix';
import type { PlatformAccount } from '@/types/account';

interface CookieUpdateModalProps {
  open: boolean;
  account: PlatformAccount | null;
  onClose: () => void;
  onSuccess: () => void;
}

const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

const CookieUpdateModal: React.FC<CookieUpdateModalProps> = ({ open, account, onClose, onSuccess }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [cookieStatus, setCookieStatus] = useState<{ valid: boolean; message: string } | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleCheck = async () => {
    if (!account) return;
    setChecking(true);
    setCookieStatus(null);
    try {
      const res = await checkCookieStatus(account.id);
      setCookieStatus(res.data as { valid: boolean; message: string });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Cookie检测失败';
      message.error(errorMsg);
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      setLoading(true);
      await updateAccountCookie(account!.id, values.cookieData);
      setSubmitted(true);
      message.success('Cookie更新成功！系统将自动同步最新数据');
      setTimeout(() => {
        onSuccess();
        handleClose();
      }, 2000);
    } catch (error) {
      if (error && typeof error === 'object' && 'errorFields' in error) return;
      message.error('Cookie更新失败，请检查数据格式');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    form.resetFields();
    setCookieStatus(null);
    setSubmitted(false);
    onClose();
  };

  return (
    <Modal
      title={`更新 Cookie — ${account?.displayName || '账号'}（${platformLabels[account?.platform || ''] || ''}）`}
      open={open}
      onCancel={handleClose}
      footer={null}
      width={560}
      destroyOnHidden
    >
      {submitted ? (
        <Result
          status="success"
          title="Cookie更新成功"
          subTitle="账号数据同步中，即将刷新页面..."
        />
      ) : (
        <div>
          <div style={{ marginBottom: 16 }}>
            <Button
              icon={React.createElement(ReloadOutlined)}
              loading={checking}
              onClick={handleCheck}
              style={{ marginBottom: 8 }}
            >
              检测当前Cookie状态
            </Button>
            {cookieStatus && (
              <div style={{
                padding: '8px 12px',
                borderRadius: 6,
                marginTop: 8,
                backgroundColor: cookieStatus.valid ? 'rgba(91, 168, 156, 0.08)' : 'rgba(232, 93, 93, 0.08)',
                border: `1px solid ${cookieStatus.valid ? '#b7eb8f' : '#ffccc7'}`,
                fontSize: 13,
              }}>
                {cookieStatus.valid ? <CheckCircleOutlined style={{ marginRight: 4 }} /> : <CloseCircleOutlined style={{ marginRight: 4 }} />}{cookieStatus.message}
              </div>
            )}
          </div>

          <Form form={form} layout="vertical">
            <Form.Item
              name="cookieData"
              label="Cookie数据"
              rules={[{ required: true, message: '请粘贴Cookie数据' }]}
              extra="在对应平台页面按F12 → Application → Cookies中复制完整Cookie数据"
            >
              <Input.TextArea
                rows={8}
                placeholder="粘贴从浏览器复制的完整Cookie数据..."
              />
            </Form.Item>
            <Space>
              <Button type="primary" loading={loading} onClick={handleSubmit}>
                更新Cookie
              </Button>
              <Button onClick={handleClose}>取消</Button>
            </Space>
          </Form>
        </div>
      )}
    </Modal>
  );
};

export default CookieUpdateModal;
