import React, { useState, useEffect } from 'react';
import { App, Card, Form, Input, Button, Divider, Alert, Space, Tag, Tooltip } from 'antd';
import { LinkOutlined, SaveOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { getSystemSettings, saveSystemSettings } from '@/services/settings';
import { usePlatformCapability, isCapabilityDisabled } from '@/hooks/useCapabilities';
import { unavailableText } from '@/services/capabilities';
import TypeWriter from '@/components/TypeWriter';

// 2026-08-22 修复：OAuth 回调地址默认值不再硬编码 localhost:3001，
// 改为由当前页面 origin 拼接 —— 生产环境自然得到正确域名，开发环境走 Umi proxy。
// 需与抖音开放平台应用配置中的回调地址保持一致。
const DOUYIN_REDIRECT_URI_DEFAULT = `${window.location.origin}/api/matrix/oauth/douyin/callback`;

const PlatformSettingsPage: React.FC = () => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [loadLoading, setLoadLoading] = useState(false);
  // Task 2.1: 视频号 OAuth 能力声明（能力表缺失时不标注，保持原有行为）
  const wechatOauthCapability = usePlatformCapability('wechat_channel', 'oauth');
  const wechatOauthDisabled = isCapabilityDisabled(wechatOauthCapability);
  const wechatOauthDisabledReason = unavailableText(wechatOauthCapability);

  useEffect(() => {
    setLoadLoading(true);
    getSystemSettings()
      .then((res) => {
        if (res.data && Object.keys(res.data).length > 0) {
          form.setFieldsValue(res.data);
        }
      })
      .catch(() => {
        message.error('加载平台配置失败');
      })
      .finally(() => setLoadLoading(false));
  }, [form]);

  const onFinish = async (values: Record<string, unknown>) => {
    setLoading(true);
    try {
      await saveSystemSettings(values);
      message.success('平台集成配置保存成功');
    } catch {
      message.error('保存失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-container">
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Alert
          message="平台集成配置说明"
          description="此处配置各平台的 OAuth 授权密钥。配置后可在账号矩阵中授权绑定平台账号。密钥获取方式：前往对应平台开发者后台创建应用。"
          type="info"
          showIcon
          icon={React.createElement(InfoCircleOutlined)}
        />

        <Card
          title={<Space><TypeWriter text="抖音 OAuth 配置" speed={50} /><Tag color="#fe2c55">Douyin</Tag></Space>}
          loading={loadLoading}
        >
          <Form
            form={form}
            layout="vertical"
            onFinish={onFinish}
            initialValues={{
              DOUYIN_CLIENT_KEY: '',
              DOUYIN_CLIENT_SECRET: '',
              DOUYIN_REDIRECT_URI: DOUYIN_REDIRECT_URI_DEFAULT,
            }}
          >
            <Divider orientation="left" style={{ fontSize: 13 }}>
              <Space>
                <LinkOutlined />
                <TypeWriter text="开放平台应用凭证" speed={30} delay={100} />
              </Space>
            </Divider>

            <Form.Item
              name="DOUYIN_CLIENT_KEY"
              label="Client Key (应用标识)"
              rules={[{ required: true, message: '请输入抖音应用 Client Key' }]}
            >
              <Input.Password placeholder="从抖音开放平台获取" />
            </Form.Item>

            <Form.Item
              name="DOUYIN_CLIENT_SECRET"
              label="Client Secret (应用密钥)"
              rules={[{ required: true, message: '请输入抖音应用 Client Secret' }]}
            >
              <Input.Password placeholder="从抖音开放平台获取" />
            </Form.Item>

            <Form.Item
              name="DOUYIN_REDIRECT_URI"
              label="回调地址 (Redirect URI)"
              rules={[{ required: true, message: '请输入回调地址' }]}
              extra="需与抖音开放平台应用配置中的回调地址完全一致"
            >
              <Input placeholder={DOUYIN_REDIRECT_URI_DEFAULT} />
            </Form.Item>

            <Alert
              style={{ marginBottom: 16 }}
              message="获取方式"
              description={
                <span>
                  登录{' '}
                  <a href="https://developer.open-douyin.com/" target="_blank" rel="noopener noreferrer">
                    https://developer.open-douyin.com/
                  </a>{' '}
                  创建应用 → 应用设置 → 查看 Client Key 和 Client Secret。
                  请在应用设置的回调地址中填写上方 Redirect URI。
                </span>
              }
              type="warning"
              showIcon
            />

            <Divider orientation="left" style={{ fontSize: 13 }}>
              <Space>
                <LinkOutlined />
                <TypeWriter text="微信视频号 API 配置" speed={30} delay={200} />
                {wechatOauthDisabled && (
                  <Tooltip title={wechatOauthDisabledReason ?? undefined}>
                    <Tag
                      style={{
                        marginInlineEnd: 0,
                        color: '#8B6210',
                        background: 'rgba(212, 165, 116, 0.15)',
                        border: 'none',
                      }}
                    >
                      OAuth 暂未开放
                    </Tag>
                  </Tooltip>
                )}
              </Space>
            </Divider>

            {wechatOauthDisabled && (
              <Alert
                style={{ marginBottom: 16 }}
                type="warning"
                showIcon
                message={wechatOauthDisabledReason ?? '该能力暂未开放'}
                description="视频号账号暂不支持 OAuth 授权绑定（token 刷新同步未实现），可在「账号矩阵 → 添加账号」中改用 Cookie 绑定方式接入。此处 AppID/AppSecret 配置仅用于视频号数据获取 API。"
              />
            )}

            <Form.Item
              name="WECHAT_APP_ID"
              label="微信公众号 AppID"
            >
              <Input placeholder="微信公众号/小程序的 AppID" />
            </Form.Item>

            <Form.Item
              name="WECHAT_APP_SECRET"
              label="微信公众号 AppSecret"
            >
              <Input.Password placeholder="微信公众号/小程序的 AppSecret" />
            </Form.Item>

            <Alert
              style={{ marginBottom: 16 }}
              message="视频号数据获取说明"
              description={
                <span>
                  微信视频号官方提供了「获取视频号账号信息」API（get_finder_attr_by_appid），
                  可获取昵称和粉丝数。需在视频号助手（channels.weixin.qq.com）中开通「开放能力」。
                  配置微信公众号 AppID 和 AppSecret 后即可自动获取。
                </span>
              }
              type="info"
              showIcon
            />

            <Divider orientation="left" style={{ fontSize: 13 }}>
              <Space>
                <LinkOutlined />
                <TypeWriter text="其他平台（即将支持）" speed={30} delay={200} />
              </Space>
            </Divider>

            <div style={{ color: 'var(--text-secondary)', padding: '8px 0' }}>
              小红书创作者 API 通过 Cookie 方式接入，无需额外配置密钥。Cookie 绑定后系统将自动获取资料数据。
            </div>

            <Form.Item style={{ marginTop: 16 }}>
              <Button
                type="primary"
                htmlType="submit"
                icon={React.createElement(SaveOutlined)}
                loading={loading}
                size="large"
              >
                保存平台配置
              </Button>
            </Form.Item>
          </Form>
        </Card>
      </Space>
    </div>
  );
};

export default PlatformSettingsPage;
