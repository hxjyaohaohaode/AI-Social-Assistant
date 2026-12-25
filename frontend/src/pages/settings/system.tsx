import React, { useState, useEffect } from 'react';
import { App, Card, Form, Input, InputNumber, Switch, Button, Divider, Select } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import { getSystemSettings, saveSystemSettings } from '@/services/settings';
import TypeWriter from '@/components/TypeWriter';
import { FlowLayout } from '@/components/FlowLayout';

const SystemSettingsPage: React.FC = () => {
  const { message } = App.useApp();

  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    getSystemSettings()
      .then((res) => {
        if (res.data && Object.keys(res.data).length > 0) {
          const data = res.data as Record<string, unknown>;
          const parsed: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(data)) {
            if (value === 'true') parsed[key] = true;
            else if (value === 'false') parsed[key] = false;
            else if (typeof value === 'string' && /^\d+$/.test(value)) parsed[key] = Number(value);
            else parsed[key] = value;
          }
          form.setFieldsValue(parsed);
        }
      })
      .catch(() => {
        message.error('加载系统配置失败');
      });
  }, [form]);

  const onFinish = async (values: Record<string, unknown>) => {
    setLoading(true);
    try {
      await saveSystemSettings(values);
      message.success('系统配置保存成功');
    } catch {
      message.error('保存失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-container" style={{ position: 'relative' }}>
      {/* FlowLayout 流式光带背景：低透明度装饰，营造科技感氛围（深度融合 7.3） */}
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0.12, zIndex: 0 }} aria-hidden="true">
        <FlowLayout color="#4A6FA5" flowSpeed={0.2} wispIntensity={2.0} wispSpeed={8.0} />
      </div>
      <div style={{ position: 'relative', zIndex: 1 }}>
        <Card title={<TypeWriter text="系统配置" speed={50} />} style={{ maxWidth: 800 }}>
          <Form
            form={form}
            layout="vertical"
            onFinish={onFinish}
            initialValues={{
              siteName: '顺势而为AI矩阵系统',
              defaultPlatform: 'douyin',
              maxConcurrentTasks: 5,
              autoPublish: false,
              contentReviewEnabled: true,
              notificationEnabled: true,
              dataRetentionDays: 90,
            }}
          >
            <Divider orientation="left"><TypeWriter text="基本配置" speed={30} delay={100} /></Divider>
            <Form.Item name="siteName" label="站点名称" rules={[{ required: true }]}>
              <Input placeholder="站点名称" />
            </Form.Item>
            <Form.Item name="defaultPlatform" label="默认平台">
              <Select options={[
                { value: 'douyin', label: '抖音' },
                { value: 'xiaohongshu', label: '小红书' },
                { value: 'wechat_channel', label: '视频号' },
              ]} />
            </Form.Item>

            <Divider orientation="left"><TypeWriter text="任务配置" speed={30} delay={200} /></Divider>
            <Form.Item name="maxConcurrentTasks" label="最大并发任务数">
              <InputNumber min={1} max={20} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="autoPublish" label="自动发布" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item name="contentReviewEnabled" label="内容审核" valuePropName="checked">
              <Switch />
            </Form.Item>

            <Divider orientation="left"><TypeWriter text="通知配置" speed={30} delay={300} /></Divider>
            <Form.Item name="notificationEnabled" label="启用通知" valuePropName="checked">
              <Switch />
            </Form.Item>

            <Divider orientation="left"><TypeWriter text="数据配置" speed={30} delay={400} /></Divider>
            <Form.Item name="dataRetentionDays" label="数据保留天数">
              <InputNumber min={7} max={365} style={{ width: '100%' }} />
            </Form.Item>

            <Form.Item>
              <Button type="primary" htmlType="submit" loading={loading} icon={React.createElement(SaveOutlined)}>
                保存配置
              </Button>
            </Form.Item>
          </Form>
        </Card>
      </div>
    </div>
  );
};

export default SystemSettingsPage;
