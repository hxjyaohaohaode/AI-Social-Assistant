/**
 * Cookie 扫码登录弹窗 — 自包含登录流程（生成二维码 + 每 3 秒轮询登录状态）。
 *
 * 设计意图：
 *   - 登录表单/二维码/轮询状态收敛在组件内部，父组件只控制 open 与成功回调
 *   - 登录成功后自动清理表单并回调 onSuccess（父组件刷新列表）
 */
import React, { useEffect, useState } from 'react';
import { Alert, App, Button, Input, Modal, QRCode, Select, Space, Typography } from 'antd';
import { QrcodeOutlined } from '@ant-design/icons';
import { cookieApi, type CookiePlatform } from '@/services/cookie-bridge';
import type { ApiResponse } from '@/types/api';
import { PLATFORM_LABEL } from '../constants';

const { Paragraph } = Typography;

interface CookieLoginModalProps {
  open: boolean;
  /** 关闭弹窗（组件内部已完成轮询停止与表单清理） */
  onClose: () => void;
  /** 扫码登录成功后回调（父组件刷新 Cookie 列表） */
  onSuccess: () => void;
}

const CookieLoginModal: React.FC<CookieLoginModalProps> = ({ open, onClose, onSuccess }) => {
  const { message } = App.useApp();

  const [loginPlatform, setLoginPlatform] = useState<CookiePlatform>('douyin');
  const [loginAccount, setLoginAccount] = useState('');
  const [loginQrUrl, setLoginQrUrl] = useState<string | undefined>();
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginPolling, setLoginPolling] = useState(false);

  const handleClose = () => {
    onClose();
    setLoginPolling(false);
    setLoginQrUrl(undefined);
    setLoginAccount('');
  };

  // 扫码登录流程
  const handleStartLogin = async () => {
    if (!loginAccount.trim()) {
      message.warning('请输入账号名');
      return;
    }
    setLoginLoading(true);
    setLoginQrUrl(undefined);
    try {
      const res = await cookieApi.startLogin({ platform: loginPlatform, account: loginAccount.trim() });
      const result = (res as ApiResponse<{ qr_code_url?: string; qr_code_image?: string; success: boolean; error_message?: string }>).data;
      if (result.success && (result.qr_code_url || result.qr_code_image)) {
        setLoginQrUrl(result.qr_code_url || result.qr_code_image);
        message.success('二维码已生成，请使用平台 App 扫码');
        // 开始轮询登录状态
        setLoginPolling(true);
      } else {
        message.error(result.error_message || '生成二维码失败');
      }
    } catch (err) {
      message.error('启动扫码登录失败');
    } finally {
      setLoginLoading(false);
    }
  };

  // 轮询登录状态
  useEffect(() => {
    if (!loginPolling || !loginAccount.trim()) return;
    const timer = setInterval(async () => {
      try {
        const res = await cookieApi.checkLogin({
          platform: loginPlatform,
          account: loginAccount.trim(),
        });
        const result = (res as ApiResponse<{ logged_in: boolean; status: string }>).data;
        if (result.logged_in) {
          message.success('扫码登录成功');
          setLoginPolling(false);
          onClose();
          setLoginAccount('');
          setLoginQrUrl(undefined);
          onSuccess();
        }
      } catch (err) {
        // 静默失败，继续轮询
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [loginPolling, loginPlatform, loginAccount, onClose, onSuccess, message]);

  return (
    <Modal
      title="Cookie 扫码登录"
      open={open}
      onCancel={handleClose}
      footer={[
        <Button key="close" onClick={handleClose}>
          关闭
        </Button>,
        <Button
          key="start"
          type="primary"
          icon={React.createElement(QrcodeOutlined)}
          loading={loginLoading}
          onClick={handleStartLogin}
        >
          生成二维码
        </Button>,
      ]}
      width={520}
    >
      <Space direction="vertical" style={{ width: '100%' }} size="middle">
        <Alert
          type="info"
          showIcon
          message="使用平台 App 扫描下方二维码完成登录"
          description="登录成功后 Cookie 会自动保存到系统中，可作为 OAuth 失败时的降级通道。"
        />
        <Space style={{ width: '100%' }}>
          <Select
            value={loginPlatform}
            onChange={setLoginPlatform}
            style={{ width: 140 }}
            options={(Object.keys(PLATFORM_LABEL) as CookiePlatform[]).map((p) => ({
              label: PLATFORM_LABEL[p],
              value: p,
            }))}
          />
          <Input
            placeholder="账号名（与矩阵账号一致）"
            value={loginAccount}
            onChange={(e) => setLoginAccount(e.target.value)}
            style={{ flex: 1 }}
          />
        </Space>
        {loginPolling && (
          <Alert
            type="warning"
            showIcon
            message="正在等待扫码确认..."
            description="每 3 秒自动检测登录状态，请使用平台 App 扫描二维码。"
          />
        )}
        {loginQrUrl && (
          <div style={{ textAlign: 'center', padding: 16 }}>
            <QRCode
              value={loginQrUrl}
              size={240}
              iconSize={40}
              errorLevel="M"
            />
            <Paragraph type="secondary" style={{ marginTop: 12, fontSize: 12 }}>
              二维码有效期 5 分钟，超时请重新生成
            </Paragraph>
          </div>
        )}
      </Space>
    </Modal>
  );
};

export default CookieLoginModal;