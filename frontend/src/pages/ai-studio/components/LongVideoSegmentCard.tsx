import React, { useState, useCallback } from 'react';
import { App, Card, Button, Space, Typography, Tag, Modal, Tooltip, Progress, Empty } from 'antd';
import { PlayCircleOutlined, RedoOutlined, ClockCircleOutlined, CheckCircleOutlined, LoadingOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import type { VideoGenerationResult, AiTask } from '@/types/ai';

const { Text, Paragraph } = Typography;

export interface LongVideoSegment {
  /** 段索引（0-based） */
  segmentIndex: number;
  /** 该段对应的任务（首次生成或最近一次重生成） */
  task?: AiTask;
  /** 该段的生成结果（已完成的段才有） */
  result?: VideoGenerationResult;
  /** 段状态：未生成 / 生成中 / 已完成 / 失败 */
  status: 'pending' | 'processing' | 'completed' | 'failed';
  /** 段时长（秒） */
  duration: number;
}

interface LongVideoSegmentCardProps {
  /** 父任务 ID（用于调用 continue 接口重生成） */
  parentTaskId: string;
  /** 所有段列表（按 segmentIndex 升序） */
  segments: LongVideoSegment[];
  /** 重生成单段回调。返回新生成的 subTask */
  onRegenerateSegment: (segmentIndex: number) => Promise<void>;
  /** 是否有段正在重生成（用于禁用其他重生成按钮，避免并发） */
  regeneratingSegmentIndex?: number | null;
}

/**
 * 长视频分段卡片
 *
 * 设计意图（Task 13 SubTask 13.3）：
 * - 以时间轴形式展示所有分段
 * - 每段独立预览（点击播放按钮）
 * - 不满意的段可单独点击"重新生成"，仅重生成该段，不影响其他段
 * - 重生成会调用后端 /ai/video/continue/:taskId 接口，传入 segmentIndex
 *
 * 设计规范合规：
 * - 非对称构图：每段卡片左侧缩略图 + 右侧信息
 * - Spring 动效：hover 浮起、按下下沉
 * - 浅色配色 + 半透明色块
 */
const LongVideoSegmentCard: React.FC<LongVideoSegmentCardProps> = ({
  parentTaskId,
  segments,
  onRegenerateSegment,
  regeneratingSegmentIndex = null,
}) => {
  const { message } = App.useApp();
  const [previewSegment, setPreviewSegment] = useState<LongVideoSegment | null>(null);

  const handleRegenerate = useCallback(
    async (segment: LongVideoSegment) => {
      if (regeneratingSegmentIndex !== null) {
        message.warning('当前已有段在重生成中，请等待完成');
        return;
      }
      try {
        await onRegenerateSegment(segment.segmentIndex);
        message.success(`第 ${segment.segmentIndex + 1} 段已提交重新生成`);
      } catch (err) {
        const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
        const backendMessage = axiosErr.response?.data?.message;
        message.error(`重新生成失败：${backendMessage || axiosErr.message || '未知错误'}`);
      }
    },
    [onRegenerateSegment, regeneratingSegmentIndex, message],
  );

  const renderStatusTag = (status: LongVideoSegment['status']) => {
    switch (status) {
      case 'completed':
        return <Tag color="success" icon={<CheckCircleOutlined />}>已完成</Tag>;
      case 'processing':
        return <Tag color="processing" icon={<LoadingOutlined />}>生成中</Tag>;
      case 'failed':
        return <Tag color="error" icon={<ExclamationCircleOutlined />}>失败</Tag>;
      default:
        return <Tag color="default" icon={<ClockCircleOutlined />}>等待中</Tag>;
    }
  };

  if (segments.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="尚未生成分段"
        style={{ padding: 24 }}
      />
    );
  }

  const completedCount = segments.filter((s) => s.status === 'completed').length;
  const totalDuration = segments.reduce((sum, s) => sum + s.duration, 0);

  return (
    <div>
      <Card size="small" style={{ marginBottom: 12, background: 'var(--card-bg, #FAF9F7)' }}>
        <Space size={16} wrap>
          <Text strong>长视频分段总览</Text>
          <Tag color="blue">{segments.length} 段</Tag>
          <Tag color="success">已完成 {completedCount}/{segments.length}</Tag>
          <Tag color="default">总时长 {totalDuration}s</Tag>
          <Text type="secondary" style={{ fontSize: 12 }}>
            父任务：{parentTaskId.slice(0, 8)}...
          </Text>
        </Space>
        <Progress
          percent={segments.length === 0 ? 0 : Math.round((completedCount / segments.length) * 100)}
          status={completedCount === segments.length ? 'success' : 'active'}
          style={{ marginTop: 8 }}
        />
      </Card>

      <Space direction="vertical" style={{ width: '100%' }} size={8}>
        {segments.map((segment) => {
          const isRegenerating = regeneratingSegmentIndex === segment.segmentIndex;
          const canPreview = !!segment.result?.videoUrl;
          return (
            <Card
              key={segment.segmentIndex}
              size="small"
              hoverable
              style={{
                transition: 'transform 180ms cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 180ms ease',
              }}
            >
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                {/* 左侧：段编号 + 缩略图 */}
                <div style={{ flex: '0 0 140px', position: 'relative' }}>
                  <div
                    style={{
                      position: 'relative',
                      width: '100%',
                      aspectRatio: '16 / 9',
                      borderRadius: 6,
                      overflow: 'hidden',
                      background: '#1A1A1E',
                    }}
                  >
                    {segment.result?.coverUrl ? (
                      <img
                        src={segment.result.coverUrl}
                        alt={`segment-${segment.segmentIndex + 1}`}
                        loading="lazy"
                        decoding="async"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.85 }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#7A7A82',
                        }}
                      >
                        <ClockCircleOutlined style={{ fontSize: 22 }} />
                      </div>
                    )}
                    {canPreview && (
                      <Button
                        type="primary"
                        shape="circle"
                        icon={<PlayCircleOutlined />}
                        size="middle"
                        aria-label={`预览第 ${segment.segmentIndex + 1} 段`}
                        onClick={() => setPreviewSegment(segment)}
                        style={{
                          position: 'absolute',
                          top: '50%',
                          left: '50%',
                          transform: 'translate(-50%, -50%)',
                          minWidth: 32,
                          width: 32,
                          height: 32,
                        }}
                      />
                    )}
                  </div>
                </div>

                {/* 右侧：信息 + 操作 */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <Text strong>第 {segment.segmentIndex + 1} 段</Text>
                    {renderStatusTag(segment.status)}
                    <Tag>{segment.duration}s</Tag>
                  </div>
                  {segment.result?.resolution && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      分辨率：{segment.result.resolution} · 费用：¥{segment.result.cost.toFixed(2)}
                    </Text>
                  )}
                  {segment.task?.inputParams &&
                    typeof segment.task.inputParams === 'object' &&
                    'prompt' in segment.task.inputParams && (
                      <Paragraph
                        type="secondary"
                        ellipsis={{ rows: 1 }}
                        style={{ marginTop: 4, marginBottom: 0, fontSize: 12 }}
                      >
                        {String(segment.task.inputParams.prompt)}
                      </Paragraph>
                    )}
                  <Space size={4} style={{ marginTop: 8 }}>
                    <Tooltip title="预览该段视频">
                      <Button
                        size="small"
                        icon={<PlayCircleOutlined />}
                        onClick={() => setPreviewSegment(segment)}
                        disabled={!canPreview}
                      >
                        预览
                      </Button>
                    </Tooltip>
                    <Tooltip title="重新生成该段（不影响其他段）">
                      <Button
                        size="small"
                        icon={<RedoOutlined />}
                        onClick={() => handleRegenerate(segment)}
                        loading={isRegenerating}
                        disabled={regeneratingSegmentIndex !== null && !isRegenerating}
                      >
                        {isRegenerating ? '重生成中...' : '重新生成'}
                      </Button>
                    </Tooltip>
                  </Space>
                </div>
              </div>
            </Card>
          );
        })}
      </Space>

      <Modal
        open={!!previewSegment}
        footer={null}
        onCancel={() => setPreviewSegment(null)}
        width={720}
        destroyOnHidden
        title={previewSegment ? `第 ${previewSegment.segmentIndex + 1} 段预览` : '视频预览'}
      >
        {previewSegment?.result?.videoUrl && (
          <video
            src={previewSegment.result.videoUrl}
            controls
            autoPlay
            style={{ width: '100%', maxHeight: '70vh' }}
          />
        )}
      </Modal>
    </div>
  );
};

export default LongVideoSegmentCard;
