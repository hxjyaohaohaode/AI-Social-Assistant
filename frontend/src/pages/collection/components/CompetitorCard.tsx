import React from 'react';
import { Card, Avatar, Typography, Tag, Space } from 'antd';
import { EyeOutlined, HeartOutlined, MessageOutlined } from '@ant-design/icons';
import type { CollectedContent } from '@/services/collection';

const { Text, Paragraph } = Typography;

interface CompetitorCardProps {
  data: CollectedContent;
}

/**
 * 竞品内容卡片
 * 字段对齐：authorName/authorAvatar 为可选（后端可能缺失），metrics 为 Record<string, unknown>。
 * 数学处理：metrics 各项值类型不确定，统一通过 toNumber 安全转换为数字进行展示。
 */
const toNumber = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

const CompetitorCard: React.FC<CompetitorCardProps> = ({ data }) => {
  const metrics = data.metrics || {};
  const authorName = data.authorName || '匿名作者';
  const authorInitial = authorName.charAt(0) || '?';

  return (
    <Card hoverable size="small">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <Avatar size="small" src={data.authorAvatar}>{authorInitial}</Avatar>
        <Text strong ellipsis style={{ maxWidth: 120 }}>{authorName}</Text>
        <Tag>{data.platform}</Tag>
      </div>
      {data.coverUrl && (
        <img src={data.coverUrl} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 6, marginBottom: 8 }} />
      )}
      <Paragraph ellipsis={{ rows: 2 }} style={{ marginBottom: 8 }}>{data.title}</Paragraph>
      <Space size={12} style={{ color: 'var(--text-tertiary)', fontSize: 12 }}>
        <span><EyeOutlined /> {toNumber(metrics.views)}</span>
        <span><HeartOutlined /> {toNumber(metrics.likes)}</span>
        <span><MessageOutlined /> {toNumber(metrics.comments)}</span>
      </Space>
    </Card>
  );
};

export default CompetitorCard;
