import React, { useEffect, useState } from 'react';
import { App, Card, Form, Input, Select, Button, Space, Spin } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import ContentEditor from './components/ContentEditor';
import { getContent, updateContent } from '@/services/content';
import type { Content } from '@/types/content';
import TypeWriter from '@/components/TypeWriter';

const ContentEditPage: React.FC = () => {
  const { message } = App.useApp();

  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const result = await getContent(id!);
        const content = result.data;
        form.setFieldsValue({
          title: content.title,
          contentType: content.contentType,
          platform: content.platform,
          hashtags: content.hashtags,
          body: content.body,
        });
      } catch {
        message.error('获取内容失败');
      } finally {
        setLoading(false);
      }
    };
    if (id) fetchData();
  }, [id, form]);

  const onFinish = async (values: { title: string; contentType: string; platform: string; hashtags: string[]; body: string }) => {
    setSubmitting(true);
    try {
      await updateContent(id!, {
        title: values.title,
        body: values.body,
        contentType: values.contentType as Content['contentType'],
        platform: values.platform,
        hashtags: values.hashtags,
      });
      message.success('内容更新成功');
      navigate('/content/list');
    } catch {
      message.error('更新失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 100 }}><Spin size="large" /></div>;
  }

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="编辑内容" speed={50} />}
        extra={
          <Button icon={React.createElement(ArrowLeftOutlined)} onClick={() => navigate('/content/list')}>
            返回列表
          </Button>
        }
      >
        <Form form={form} layout="vertical" onFinish={onFinish} style={{ maxWidth: 800 }}>
          <Form.Item name="title" label="标题" rules={[{ required: true, message: '请输入标题' }]}>
            <Input placeholder="请输入内容标题" maxLength={200} showCount />
          </Form.Item>
          <Space size="large" style={{ width: '100%' }}>
            <Form.Item name="contentType" label="内容类型" rules={[{ required: true }]}>
              <Select style={{ width: 160 }} options={[
                { value: 'article', label: '图文' },
                { value: 'image', label: '图片' },
                { value: 'video', label: '视频' },
                { value: 'mixed', label: '混合' },
              ]} />
            </Form.Item>
            <Form.Item name="platform" label="发布平台" rules={[{ required: true }]}>
              <Select style={{ width: 300 }} options={[
                { value: 'douyin', label: '抖音' },
                { value: 'xiaohongshu', label: '小红书' },
                { value: 'wechat_channel', label: '视频号' },
              ]} />
            </Form.Item>
          </Space>
          <Form.Item name="hashtags" label="标签">
            <Select mode="tags" placeholder="输入标签后回车" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="body" label="正文" rules={[{ required: true, message: '请输入正文内容' }]}>
            <ContentEditor />
          </Form.Item>
          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={submitting}>保存修改</Button>
              <Button onClick={() => navigate('/content/list')}>取消</Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
};

export default ContentEditPage;
