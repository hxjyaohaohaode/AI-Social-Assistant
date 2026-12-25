import React, { useState, useEffect } from 'react';
import { App, Card, Form, Input, Select, Button, Space } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import ContentEditor from './components/ContentEditor';
import { createContent } from '@/services/content';
import type { ContentType } from '@/types/content';
import TypeWriter from '@/components/TypeWriter';
import { InputField, Step } from '@/components/InputField';

interface CopyFromState {
  title?: string;
  body?: string;
  contentType?: ContentType;
  hashtags?: string[];
  coverText?: string;
}

const ContentCreatePage: React.FC = () => {
  const { message } = App.useApp();

  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  // 流程衔接（任务1）：读取 URL query 的选题/采集参数，自动预填到表单
  // 设计意图：从选题规划页跳转过来时携带 topicId/topicTitle/desc/platform，免去重复输入
  useEffect(() => {
    const topicId = searchParams.get('topicId');
    const topicTitle = searchParams.get('topicTitle');
    const desc = searchParams.get('desc');
    const platform = searchParams.get('platform');
    const title = searchParams.get('title');

    if (topicId || topicTitle || title || desc || platform) {
      form.setFieldsValue({
        title: topicTitle || title || undefined,
        body: desc || undefined,
        platform: platform || undefined,
      });
      if (topicId || topicTitle) {
        message.info('已从选题预填表单，请确认后提交');
      }
    }
  }, [searchParams, form, message]);

  // 复制功能：从 list 页面 navigate 传递的 copyFrom state 预填表单
  useEffect(() => {
    const copyFrom = (location.state as { copyFrom?: CopyFromState } | null)?.copyFrom;
    if (copyFrom) {
      form.setFieldsValue({
        title: copyFrom.title ? `${copyFrom.title}（副本）` : undefined,
        body: copyFrom.body,
        contentType: copyFrom.contentType,
        hashtags: copyFrom.hashtags,
      });
      message.info('已从源内容预填表单，请确认后提交');
    }
  }, [location.state, form, message]);

  const onFinish = async (values: { title: string; contentType: ContentType; platform: string; hashtags: string[]; body: string }) => {
    setSubmitting(true);
    try {
      // 流程衔接（任务1）：创建内容成功后跳转到发布页，携带 contentId/contentTitle 供预选
      const result = await createContent({
        title: values.title,
        body: values.body,
        contentType: values.contentType,
        platform: values.platform,
        hashtags: values.hashtags,
        // 对齐后端 CreateContentDto.topicId：从选题跳转创建时携带，
        // 后端据此回写选题状态 in_progress（Task 4.1 选题→创作血缘闭环）
        topicId: searchParams.get('topicId') ?? undefined,
      });
      message.success('内容创建成功，即将跳转发布页');
      const createdId = result.data?.id ?? '';
      const params = new URLSearchParams({
        contentId: createdId,
        contentTitle: values.title,
      });
      navigate(`/matrix/publish?${params.toString()}`);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '创建失败，请稍后重试';
      message.error(errorMsg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="创作内容" speed={50} />}
        extra={
          <Button icon={React.createElement(ArrowLeftOutlined)} onClick={() => navigate('/content/list')}>
            返回列表
          </Button>
        }
      >
        <Form form={form} layout="vertical" onFinish={onFinish} style={{ maxWidth: 800 }}>
          {/* InputField 分步表单：将创建流程拆分为3步，降低认知负荷（渐进式浏览 8.1） */}
          <InputField
            onFinalStepCompleted={() => form.submit()}
            nextButtonText="下一步"
            backButtonText="上一步"
            nextButtonProps={{ disabled: submitting }}
          >
            <Step>
              {/* 步骤1: 基本信息 */}
              <div style={{ padding: '8px 0' }}>
                <div style={{ marginBottom: 16, fontSize: 13, color: 'var(--text-secondary, #6B6A66)' }}>
                  第一步 · 填写内容基本信息
                </div>
                <Form.Item name="title" label="标题" rules={[{ required: true, message: '请输入标题' }]}>
                  <Input placeholder="请输入内容标题" maxLength={200} showCount />
                </Form.Item>
                <Space size="large" style={{ width: '100%' }}>
                  <Form.Item name="contentType" label="内容类型" rules={[{ required: true }]} initialValue="article">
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
              </div>
            </Step>
            <Step>
              {/* 步骤2: 内容详情 */}
              <div style={{ padding: '8px 0' }}>
                <div style={{ marginBottom: 16, fontSize: 13, color: 'var(--text-secondary, #6B6A66)' }}>
                  第二步 · 填写内容详情
                </div>
                <Form.Item name="hashtags" label="标签">
                  <Select mode="tags" placeholder="输入标签后回车" style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="body" label="正文" rules={[{ required: true, message: '请输入正文内容' }]}>
                  <ContentEditor />
                </Form.Item>
              </div>
            </Step>
            <Step>
              {/* 步骤3: 确认提交 */}
              <div style={{ padding: '24px 0', textAlign: 'center' }}>
                <div style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-color, #1A1A1E)', marginBottom: 8 }}>
                  确认信息无误
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary, #6B6A66)' }}>
                  点击&quot;完成&quot;按钮提交内容，提交后可在内容列表中查看
                </div>
              </div>
            </Step>
          </InputField>
        </Form>
      </Card>
    </div>
  );
};

export default ContentCreatePage;
