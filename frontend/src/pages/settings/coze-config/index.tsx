import React, { useState, useEffect, useCallback } from 'react';
import {
  App,
  Card,
  Form,
  Input,
  Button,
  Switch,
  Divider,
  Alert,
  Space,
  Tag,
  Typography,
  Result,
} from 'antd';
import {
  SaveOutlined,
  ApiOutlined,
  CheckCircleOutlined,
  LinkOutlined,
  InfoCircleOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import TypeWriter from '@/components/TypeWriter';
import {
  getCozeConfig,
  updateCozeConfig,
  testCozeConnection,
} from '@/services/sprite-assistant';
import type { CozeConfig, CozeTestResult } from '@/services/sprite-assistant';

const { Text, Link } = Typography;

/**
 * Coze 配置页（设置 → Coze 配置）
 *
 * 设计意图：
 *   1. 提供 API Token、工作流 ID、启用开关的统一配置入口
 *   2. Token 通过密码输入框录入，后端 AES-256-GCM 加密存储
 *   3. 提供"测试连通性"按钮，验证 Token 与工作流可达性
 *
 * 信息来源：任务规格书 SubTask 10.6
 *
 * 安全说明：
 *   - Token 永远不在前端缓存或日志中明文出现
 *   - 后端返回的是掩码 token（如 "pat_****xyz"），仅用于判断是否已配置
 *   - 保存时 token 字段留空表示不更新（避免回显空字段覆盖原值）
 */

const CozeConfigPage: React.FC = () => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [loadLoading, setLoadLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<CozeTestResult | null>(null);
  const [config, setConfig] = useState<CozeConfig | null>(null);

  // 加载已有配置
  useEffect(() => {
    setLoadLoading(true);
    getCozeConfig()
      .then((res) => {
        const data = res.data;
        if (data) {
          setConfig(data);
          form.setFieldsValue({
            enabled: data.enabled,
            xiaohongshuWorkflowId: data.xiaohongshuWorkflowId || '',
            douyinWorkflowId: data.douyinWorkflowId || '',
            webHotspotWorkflowId: data.webHotspotWorkflowId || '',
            // token 字段留空，避免覆盖原值；通过 hasToken 显示是否已配置
            apiToken: '',
          });
        }
      })
      .catch(() => {
        message.error('加载 Coze 配置失败');
      })
      .finally(() => setLoadLoading(false));
  }, [form, message]);

  const handleSave = useCallback(
    async (values: {
      enabled: boolean;
      apiToken?: string;
      xiaohongshuWorkflowId?: string;
      douyinWorkflowId?: string;
      webHotspotWorkflowId?: string;
    }) => {
      setLoading(true);
      try {
        // 仅在用户输入了 token 时才传给后端（避免空串覆盖原值）
        const payload: Record<string, unknown> = {
          enabled: values.enabled,
          xiaohongshuWorkflowId: values.xiaohongshuWorkflowId || '',
          douyinWorkflowId: values.douyinWorkflowId || '',
          webHotspotWorkflowId: values.webHotspotWorkflowId || '',
        };
        if (values.apiToken && values.apiToken.trim()) {
          payload.apiToken = values.apiToken.trim();
        }
        const res = await updateCozeConfig(payload);
        setConfig(res.data);
        form.setFieldsValue({ apiToken: '' });
        message.success('Coze 配置保存成功');
      } catch {
        message.error('保存失败，请重试');
      } finally {
        setLoading(false);
      }
    },
    [form, message],
  );

  const handleTest = useCallback(async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testCozeConnection();
      setTestResult(res.data);
      if (res.data?.success) {
        message.success(res.data.message || '连通性测试通过');
      } else {
        message.warning(res.data?.message || '连通性测试失败');
      }
    } catch {
      message.error('连通性测试请求失败');
    } finally {
      setTesting(false);
    }
  }, [message]);

  return (
    <div className="page-container">
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Alert
          message="Coze 工作流配置说明"
          description={
            <span>
              Coze 用于驱动多平台信息搜集（小红书 / 抖音 / 网络热点）。配置流程：
              <br />
              1. 前往{' '}
              <Link
                href="https://www.coze.cn/open/oauth/pats"
                target="_blank"
                rel="noopener noreferrer"
              >
                Coze 个人访问令牌页
              </Link>{' '}
              生成 PAT（以 pat_ 开头）
              <br />
              2. 在 Coze 工作流编排页发布工作流后，从 URL 中获取 workflow_id
              <br />
              3. 将 Token 与各平台工作流 ID 填入下方表单并保存
              <br />
              4. 点击「测试连通性」验证配置是否生效
            </span>
          }
          type="info"
          showIcon
          icon={React.createElement(InfoCircleOutlined)}
        />

        <Card
          title={
            <Space>
              <TypeWriter text="Coze 配置" speed={50} />
              {config?.hasToken ? (
                <Tag icon={<CheckCircleOutlined />} color="success">
                  Token 已配置
                </Tag>
              ) : (
                <Tag color="warning">Token 未配置</Tag>
              )}
              {config?.apiTokenMasked ? (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  当前: {config.apiTokenMasked}
                </Text>
              ) : null}
            </Space>
          }
          loading={loadLoading}
          extra={
            <Button
              icon={React.createElement(ThunderboltOutlined)}
              onClick={handleTest}
              loading={testing}
            >
              测试连通性
            </Button>
          }
        >
          <Form
            form={form}
            layout="vertical"
            onFinish={handleSave}
            initialValues={{
              enabled: true,
              apiToken: '',
              xiaohongshuWorkflowId: '',
              douyinWorkflowId: '',
              webHotspotWorkflowId: '',
            }}
          >
            <Divider orientation="left" style={{ fontSize: 13 }}>
              <Space>
                <ApiOutlined />
                <TypeWriter text="基础配置" speed={30} delay={100} />
              </Space>
            </Divider>

            <Form.Item
              name="apiToken"
              label="API Token（个人访问令牌 PAT）"
              extra="留空表示不更新原 Token。Coze PAT 通常以 pat_ 开头，从 Coze 平台生成。"
            >
              <Input.Password
                placeholder={config?.hasToken ? '已配置，如需更新请输入新 Token' : '请输入 Coze PAT'}
                autoComplete="new-password"
                maxLength={512}
              />
            </Form.Item>

            <Form.Item
              name="enabled"
              label="启用 Coze 服务"
              valuePropName="checked"
              extra="关闭后，多平台搜索页面将不可用"
            >
              <Switch />
            </Form.Item>

            <Divider orientation="left" style={{ fontSize: 13 }}>
              <Space>
                <LinkOutlined />
                <TypeWriter text="工作流 ID 配置" speed={30} delay={200} />
              </Space>
            </Divider>

            <Form.Item
              name="xiaohongshuWorkflowId"
              label="小红书搜索工作流 ID"
              extra="在 Coze 工作流编排页发布后，从 URL 的 workflow_id 参数获取"
            >
              <Input placeholder="如 73505836754923****" maxLength={128} />
            </Form.Item>

            <Form.Item
              name="douyinWorkflowId"
              label="抖音搜索工作流 ID"
              extra="在 Coze 工作流编排页发布后，从 URL 的 workflow_id 参数获取"
            >
              <Input placeholder="如 73505836754923****" maxLength={128} />
            </Form.Item>

            <Form.Item
              name="webHotspotWorkflowId"
              label="网络热点搜索工作流 ID"
              extra="在 Coze 工作流编排页发布后，从 URL 的 workflow_id 参数获取"
            >
              <Input placeholder="如 73505836754923****" maxLength={128} />
            </Form.Item>

            <Form.Item style={{ marginTop: 16 }}>
              <Space>
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={React.createElement(SaveOutlined)}
                  loading={loading}
                  size="large"
                >
                  保存配置
                </Button>
              </Space>
            </Form.Item>
          </Form>

          {testResult ? (
            <Result
              status={testResult.success ? 'success' : 'error'}
              title={testResult.success ? '连通性测试通过' : '连通性测试失败'}
              subTitle={testResult.message}
              extra={
                testResult.details?.debugUrl ? (
                  <Link
                    href={testResult.details.debugUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    查看工作流执行详情
                  </Link>
                ) : null
              }
              style={{ padding: '16px 0 0' }}
            />
          ) : null}
        </Card>
      </Space>
    </div>
  );
};

export default CozeConfigPage;
