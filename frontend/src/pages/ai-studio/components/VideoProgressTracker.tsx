import React from 'react';
import { Progress, Typography, Space, Tag } from 'antd';
import type { AiTaskStatus } from '@/types/ai';

const { Text } = Typography;

interface VideoProgressTrackerProps {
  progress: number;
  status: AiTaskStatus;
}

const statusLabels: Record<string, string> = {
  pending: '排队中',
  processing: '生成中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

const statusColors: Record<string, string> = {
  pending: 'default',
  processing: 'processing',
  completed: 'success',
  failed: 'error',
  cancelled: 'warning',
};

const VideoProgressTracker: React.FC<VideoProgressTrackerProps> = ({ progress, status }) => {
  return (
    <div style={{ padding: '24px 0', textAlign: 'center' }}>
      <Progress
        type="circle"
        percent={progress}
        size={120}
        status={status === 'failed' ? 'exception' : status === 'completed' ? 'success' : 'active'}
      />
      <div style={{ marginTop: 16 }}>
        <Space>
          <Tag color={statusColors[status]}>{statusLabels[status]}</Tag>
          <Text type="secondary">{progress}%</Text>
        </Space>
      </div>
      <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
        {status === 'pending' ? '任务排队中，请耐心等待...' : status === 'processing' ? 'AI正在生成视频，请勿关闭页面...' : ''}
      </Text>
    </div>
  );
};

export default VideoProgressTracker;
