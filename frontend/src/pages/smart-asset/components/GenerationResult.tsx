import React from 'react';
import { Card, Button, Space, Tag, Typography, Empty, Image as AntImage } from 'antd';
import Icon from '@/components/Icon';
import type { AiTask } from '@/types/ai';
import type { ImageGenerationResult, VideoGenerationResult } from '@/types/ai';

const { Text, Paragraph } = Typography;

interface GenerationResultProps {
  /** AI 任务结果（含输出） */
  task: AiTask | null;
  /** 加载中 */
  loading: boolean;
  /** 再生成一次 */
  onRegenerate: () => void;
  /** 保存到素材库 */
  onSaveToAssets: () => void;
  /** 发布到内容中心 */
  onPublish: () => void;
}

/**
 * 语义化创作 — 生成结果展示（三模式共享）
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 展示 AI 生成结果（图片/视频/文案）
 *   2. 提供三个操作：再生成一次 / 保存到素材库 / 发布到内容中心
 *   3. 黏土拟态质感（规范 4.4）：圆润圆角 + 柔和内阴影，传达亲和温暖
 *   4. 渐进式浏览：结果出现后采用 scaleIn 动效入场
 *
 * 信息来源：任务描述"生成结果展示后提供'再生成一次'/'保存到素材库'/'发布到内容中心'三个操作"
 */
const GenerationResult: React.FC<GenerationResultProps> = ({
  task,
  loading,
  onRegenerate,
  onSaveToAssets,
  onPublish,
}) => {
  if (loading) {
    return (
      <Card
        style={{
          background: 'rgba(212, 165, 116, 0.06)',
          backdropFilter: 'blur(12px)',
          borderRadius: 16,
          border: '1px solid rgba(212, 165, 116, 0.2)',
          animation: 'fadeIn 0.3s var(--spring-medium)',
        }}
      >
        <div style={{ textAlign: 'center', padding: 32 }}>
          <Icon name="Sparkles" size={32} color="#D4A574" spin />
          <Paragraph style={{ marginTop: 12, color: 'var(--text-secondary)' }}>
            AI 正在创作中…
          </Paragraph>
        </div>
      </Card>
    );
  }

  if (!task || !task.outputResult) {
    return (
      <Card
        style={{
          background: 'rgba(245, 243, 239, 0.5)',
          borderRadius: 16,
          border: '1px dashed rgba(209, 208, 204, 0.5)',
        }}
      >
        <Empty description="生成结果将在此处展示" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      </Card>
    );
  }

  /** 渲染图片结果 */
  const renderImageResult = (result: ImageGenerationResult) => (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <AntImage.PreviewGroup>
        <Space wrap size={8}>
          {result.images.map((img, idx) => (
            <div
              key={`${img.url}-${idx}`}
              style={{
                borderRadius: 12,
                overflow: 'hidden',
                boxShadow: '0 2px 8px rgba(26, 26, 30, 0.08)',
              }}
            >
              <img
                src={img.url}
                alt={`生成结果 ${idx + 1}`}
                style={{ width: 200, height: 200, objectFit: 'cover', display: 'block' }}
              />
            </div>
          ))}
        </Space>
      </AntImage.PreviewGroup>
      <Space size={8}>
        <Tag style={{ background: 'rgba(74, 111, 165, 0.08)', border: 'none', color: '#4A6FA5' }}>
          {result.provider}
        </Tag>
        <Text type="secondary" style={{ fontSize: 11 }}>
          成本 ¥{result.cost.toFixed(2)}
        </Text>
      </Space>
    </Space>
  );

  /** 渲染视频结果 */
  const renderVideoResult = (result: VideoGenerationResult) => (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <div
        style={{
          borderRadius: 12,
          overflow: 'hidden',
          boxShadow: '0 2px 8px rgba(26, 26, 30, 0.08)',
          maxWidth: 320,
        }}
      >
        <video
          src={result.videoUrl}
          poster={result.coverUrl}
          controls
          style={{ width: '100%', display: 'block', background: '#1A1A1E' }}
        />
      </div>
      <Space size={8} wrap>
        <Tag style={{ background: 'rgba(61, 122, 110, 0.1)', border: 'none', color: '#3D7A6E' }}>
          {result.resolution}
        </Tag>
        <Text type="secondary" style={{ fontSize: 11 }}>
          时长 {result.duration}s
        </Text>
        <Text type="secondary" style={{ fontSize: 11 }}>
          成本 ¥{result.cost.toFixed(2)}
        </Text>
      </Space>
    </Space>
  );

  return (
    <Card
      style={{
        background: 'rgba(250, 249, 247, 0.85)',
        backdropFilter: 'blur(12px)',
        borderRadius: 16,
        border: '1px solid rgba(209, 208, 204, 0.2)',
        animation: 'scaleIn 0.4s var(--spring-heavy) both',
      }}
      title={
        <Space>
          <Icon name="Sparkles" size={16} color="#4A6FA5" />
          <span>生成结果</span>
          <Tag style={{ background: 'rgba(61, 122, 110, 0.1)', border: 'none', color: '#3D7A6E' }}>
            {task.status === 'completed' ? '已完成' : task.status}
          </Tag>
        </Space>
      }
      extra={
        <Space size={8}>
          <Button
            size="small"
            icon={<Icon name="Refresh" size={14} />}
            onClick={onRegenerate}
          >
            再生成一次
          </Button>
          <Button
            size="small"
            icon={<Icon name="Save" size={14} />}
            onClick={onSaveToAssets}
          >
            保存到素材库
          </Button>
          <Button
            size="small"
            type="primary"
            icon={<Icon name="Send" size={14} color="#FAF9F7" />}
            onClick={onPublish}
          >
            发布到内容中心
          </Button>
        </Space>
      }
    >
      {task.taskType === 'image_generation' && task.outputResult
        ? renderImageResult(task.outputResult as ImageGenerationResult)
        : task.taskType === 'video_generation' && task.outputResult
          ? renderVideoResult(task.outputResult as VideoGenerationResult)
          : (
            <Paragraph>
              {(task.outputResult as { content?: string })?.content || '生成结果已就绪'}
            </Paragraph>
          )}
    </Card>
  );
};

export default GenerationResult;
