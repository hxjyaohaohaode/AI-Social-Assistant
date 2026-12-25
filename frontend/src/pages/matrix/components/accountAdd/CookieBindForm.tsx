import React, { useState } from 'react';
import { App, Form, Input, Button, Space } from 'antd';
import { createAccount } from '@/services/matrix';
import type { Platform } from '@/types/account';
import { platformLabels } from './constants';

interface CookieBindFormProps {
  /** 当前选择的平台（由父组件 OAuth 流程传入） */
  platform: Platform;
  /** 绑定成功回调（父组件用于刷新数据 + 关闭模态框） */
  onSuccess: () => void;
  /** 取消并返回 OAuth 授权流程 */
  onCancel: () => void;
}

/**
 * Cookie 数据绑定表单。
 *
 * 用于小红书、视频号等暂未开放 OAuth API 的平台：用户在浏览器登录后复制 Cookie
 * 粘贴到此处完成绑定。绑定后系统仅记录授权状态，平台数据（粉丝数等）需手动编辑。
 *
 * 自包含 cookieData / displayName / loading 状态，父组件仅需提供 platform 与回调。
 */
const CookieBindForm: React.FC<CookieBindFormProps> = ({ platform, onSuccess, onCancel }) => {
  const { message } = App.useApp();
  const [cookieData, setCookieData] = useState('');
  const [cookieDisplayName, setCookieDisplayName] = useState('');
  const [cookieLoading, setCookieLoading] = useState(false);

  const resetCookieState = () => {
    setCookieData('');
    setCookieDisplayName('');
  };

  const handleCookieBind = async () => {
    if (!cookieData.trim()) {
      message.warning('请粘贴Cookie数据');
      return;
    }
    setCookieLoading(true);
    try {
      await createAccount({
        platform,
        cookieData: cookieData.trim(),
        displayName: cookieDisplayName.trim() || undefined,
      });
      message.success(`${platformLabels[platform]} Cookie绑定成功`);
      resetCookieState();
      onSuccess();
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Cookie绑定失败，请检查数据是否正确';
      message.error(errorMsg);
    } finally {
      setCookieLoading(false);
    }
  };

  const handleCancel = () => {
    resetCookieState();
    onCancel();
  };

  return (
    <div>
      <Form layout="vertical">
        <Form.Item label="显示名称">
          <Input
            placeholder={'输入账号显示名称（可选，如"抖音-美妆号1"）'}
            value={cookieDisplayName}
            onChange={(e) => setCookieDisplayName(e.target.value)}
          />
        </Form.Item>
        <Form.Item label="Cookie数据" required>
          <Input.TextArea
            rows={6}
            placeholder="粘贴从浏览器复制的Cookie数据"
            value={cookieData}
            onChange={(e) => setCookieData(e.target.value)}
          />
        </Form.Item>
        <Space>
          <Button type="primary" loading={cookieLoading} onClick={handleCookieBind}>
            绑定账号
          </Button>
          <Button onClick={handleCancel}>返回OAuth授权</Button>
        </Space>
      </Form>
    </div>
  );
};

export default CookieBindForm;
