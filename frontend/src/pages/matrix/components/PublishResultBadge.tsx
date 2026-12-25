import React from 'react';
import { Tag } from 'antd';

interface PublishResultBadgeProps {
  status: 'pending' | 'queued' | 'scheduled' | 'publishing' | 'published' | 'failed' | 'under_review';
}

const statusConfig: Record<PublishResultBadgeProps['status'], { color: string; label: string }> = {
  pending: { color: 'default', label: '待发布' },
  queued: { color: 'blue', label: '已排队' },
  scheduled: { color: 'cyan', label: '已排期' },
  publishing: { color: 'orange', label: '发布中' },
  published: { color: 'green', label: '已发布' },
  failed: { color: 'red', label: '失败' },
  under_review: { color: 'purple', label: '审核中' },
};

const PublishResultBadge: React.FC<PublishResultBadgeProps> = ({ status }) => {
  const config = statusConfig[status];
  return <Tag color={config.color}>{config.label}</Tag>;
};

export default PublishResultBadge;
