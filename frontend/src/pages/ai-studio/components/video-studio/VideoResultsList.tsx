import React from 'react';
import { Card, Tag, Space } from 'antd';
import { CheckCircleOutlined, ClockCircleOutlined, FileTextOutlined, PictureOutlined } from '@ant-design/icons';
import type { PipelineResult } from '@/services/video-pipeline';
import { STEP_ICONS } from './constants';

/**
 * AI 视频生成结果列表组件
 *
 * 设计意图：从主组件抽离结果展示逻辑，包含总览标签栏、视频卡片列表与脚本展示。
 * 视频卡片采用 16:9 宽高比预览，无视频时展示占位图标（渐进式浏览 8.1）。
 *
 * Props 设计：
 * - result: Pipeline 生成结果（包含 videos 数组、steps 数组、totalTime 等）
 */
interface VideoResultsListProps {
  result: PipelineResult;
}

const VideoResultsList: React.FC<VideoResultsListProps> = ({ result }) => {
  const videos = result.videos || [];
  const actualSteps = result.steps || [];

  return (
    <div>
      {/* 总览 */}
      <div style={{
        background: 'var(--card-bg)',
        borderRadius: 8,
        padding: 12,
        marginBottom: 12,
        display: 'flex',
        gap: 16,
        flexWrap: 'wrap',
      }}>
        <Tag color="green" icon={<CheckCircleOutlined />}>{videos.length} 个视频</Tag>
        <Tag color="blue" icon={<ClockCircleOutlined />}>{(result.totalTime / 1000).toFixed(0)}秒</Tag>
        {actualSteps.map((s) => (
          <Tag key={s.name} color={s.status === 'completed' ? 'success' : 'error'}>
            {STEP_ICONS[s.name]} {s.name}
          </Tag>
        ))}
      </div>

      {/* 视频列表 */}
      {videos.map((video, idx) => (
        <Card
          key={idx}
          size="small"
          style={{ marginBottom: 8 }}
          hoverable
          cover={
            video.videoUrl ? (
              <div style={{ position: 'relative', paddingTop: '56.25%', background: '#1A1A1E', overflow: 'hidden' }}>
                <video
                  src={video.videoUrl}
                  poster={video.coverUrl}
                  controls
                  style={{
                    position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'contain',
                  }}
                />
              </div>
            ) : (
              <div style={{ paddingTop: '56.25%', background: '#F2F1ED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <PictureOutlined style={{ fontSize: 32, color: '#B5B4B0' }} />
              </div>
            )
          }
        >
          <Card.Meta
            title={video.title || `视频 #${idx + 1}`}
            description={
              <div>
                <div style={{ marginBottom: 4 }}>{video.description?.substring(0, 80)}</div>
                <Space size={4} wrap>
                  <Tag>{video.duration?.toFixed(0)}秒</Tag>
                  {video.storyboard && <Tag>{video.storyboard.length}个分镜</Tag>}
                </Space>
              </div>
            }
          />
        </Card>
      ))}

      {/* 脚本展示 */}
      {videos[0]?.script && (
        <Card size="small" title={<span><FileTextOutlined style={{ marginRight: 6 }} />AI 生成脚本</span>} style={{ marginTop: 8 }}>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.6, maxHeight: 200, overflow: 'auto' }}>
            {videos[0].script}
          </pre>
        </Card>
      )}
    </div>
  );
};

export default VideoResultsList;
