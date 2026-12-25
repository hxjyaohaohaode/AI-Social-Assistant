/**
 * 视频生成 — 右栏结果面板。
 *
 * 包含：长视频进度提示 / 任务进度追踪 / 长视频分段卡片 / 短视频结果列表 / 空状态。
 * 从 video.tsx 抽离以减少主文件长度。
 */
import React from 'react';
import { Col, Card, Alert, Space, Typography } from 'antd';
import TypeWriter from '@/components/TypeWriter';
import VideoProgressTracker from '../VideoProgressTracker';
import VideoResultCard from '../VideoResultCard';
import LongVideoSegmentCard, { type LongVideoSegment } from '../LongVideoSegmentCard';
import type { AiTask, VideoGenerationResult } from '@/types/ai';

const { Text } = Typography;

interface VideoResultPanelProps {
  activeTask: AiTask | null;
  longVideoProgress: { current: number; total: number } | null;
  isLongVideo: boolean;
  segments: LongVideoSegment[];
  completedVideos: Array<{ task: AiTask; result: VideoGenerationResult }>;
  regeneratingSegmentIndex: number | null;
  autoSaveToAssets: boolean;
  onRegenerateSegment: (segmentIndex: number) => Promise<void>;
}

const VideoResultPanel: React.FC<VideoResultPanelProps> = ({
  activeTask,
  longVideoProgress,
  isLongVideo,
  segments,
  completedVideos,
  regeneratingSegmentIndex,
  autoSaveToAssets,
  onRegenerateSegment,
}) => {
  const taskInProgress = activeTask && activeTask.status !== 'completed' && activeTask.status !== 'failed';
  const hasPendingSegments = segments.some((s) => s.status === 'pending' || s.status === 'processing');

  return (
    <Col xs={24} lg={14}>
      <Card title={<TypeWriter text="生成结果" speed={50} delay={200} />}>
        {longVideoProgress && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={`长视频生成中：第 ${longVideoProgress.current + 1}/${longVideoProgress.total} 段`}
            description="长视频采用尾帧续写+拼接方式生成，每段完成后自动续写下一段，请耐心等待"
          />
        )}
        {taskInProgress && (
          <VideoProgressTracker progress={activeTask!.progress} status={activeTask!.status} />
        )}

        {isLongVideo && segments.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <LongVideoSegmentCard
              parentTaskId={activeTask?.id || completedVideos[0]?.task.id || 'long-video'}
              segments={segments}
              onRegenerateSegment={onRegenerateSegment}
              regeneratingSegmentIndex={regeneratingSegmentIndex}
            />
          </div>
        )}

        {completedVideos.length === 0 && !activeTask && (
          <div className="empty-state-text" style={{ textAlign: 'center', padding: 60 }}>
            选择生成模式，输入提示词开始生成视频
          </div>
        )}

        {!isLongVideo && (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            {completedVideos.map((item, index) => (
              <VideoResultCard
                key={item.task.id || index}
                result={item.result}
                task={item.task}
                autoSave={autoSaveToAssets}
              />
            ))}
          </Space>
        )}

        {isLongVideo && completedVideos.length > 0 && !hasPendingSegments && (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            <Text type="secondary" style={{ fontSize: 12 }}>
              拼接后的完整长视频（如后端已合成）：
            </Text>
            {completedVideos
              .filter((v) => v.result.currentSegment === undefined || v.result.currentSegment === v.result.segments)
              .map((item, index) => (
                <VideoResultCard
                  key={item.task.id || index}
                  result={item.result}
                  task={item.task}
                  autoSave={autoSaveToAssets}
                />
              ))}
          </Space>
        )}
      </Card>
    </Col>
  );
};

export default VideoResultPanel;
