/**
 * SearchResultItem —— 多平台搜索单条结果卡片
 *
 * 设计意图：
 *   - 展示标题、作者、内容摘要、互动数据、原文链接
 *   - 使用 List.Item + Avatar + Typography 组合，与 ContentDataTable 风格一致
 *   - 互动数据使用图标 + 数字，紧凑且语义清晰
 *   - React.memo 优化重渲染：仅当 item 变化时重新渲染
 *
 * 从 search.tsx 抽离以满足 ≤300 行约束。
 */
import React from 'react';
import { List, Tag, Avatar, Typography, Space, Tooltip } from 'antd';
import {
  MessageOutlined,
  ShareAltOutlined,
  StarOutlined,
  LinkOutlined,
  HeartFilled,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { SearchResult } from '@/services/sprite-assistant';
import { PLATFORM_OPTIONS, PLATFORM_LABEL_MAP } from '../constants';

const { Text, Paragraph } = Typography;

/**
 * 数字格式化：>= 10000 显示为 "1.2w"，>= 1000 显示为 "1.2k"
 */
function formatNumber(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '0';
  if (n >= 10000) return `${(n / 10000).toFixed(1)}w`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

const SearchResultItem: React.FC<{ item: SearchResult }> = React.memo(({ item }) => {
  const platformColor =
    PLATFORM_OPTIONS.find((p) => p.value === item.platform)?.color ?? '#4A6FA5';

  return (
    <List.Item
      key={item.id}
      actions={[
        <Tooltip title="点赞数" key="likes">
          <Space size={4}>
            <HeartFilled style={{ color: '#E85D5D' }} />
            <Text type="secondary">{formatNumber(item.likes)}</Text>
          </Space>
        </Tooltip>,
        <Tooltip title="评论数" key="comments">
          <Space size={4}>
            <MessageOutlined />
            <Text type="secondary">{formatNumber(item.comments)}</Text>
          </Space>
        </Tooltip>,
        item.shares !== undefined ? (
          <Tooltip title="转发数" key="shares">
            <Space size={4}>
              <ShareAltOutlined />
              <Text type="secondary">{formatNumber(item.shares)}</Text>
            </Space>
          </Tooltip>
        ) : null,
        item.saves !== undefined ? (
          <Tooltip title="收藏数" key="saves">
            <Space size={4}>
              <StarOutlined />
              <Text type="secondary">{formatNumber(item.saves)}</Text>
            </Space>
          </Tooltip>
        ) : null,
        item.url ? (
          <Tooltip title="查看原文" key="url">
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`查看 ${item.title} 的原文`}
            >
              <LinkOutlined /> 原文
            </a>
          </Tooltip>
        ) : null,
      ].filter(Boolean)}
    >
      <List.Item.Meta
        avatar={
          <Avatar
            size="small"
            style={{ backgroundColor: platformColor }}
            aria-hidden="true"
          >
            {PLATFORM_LABEL_MAP[item.platform]?.charAt(0) ?? '?'}
          </Avatar>
        }
        title={
          <Space size={8}>
            <Text strong ellipsis style={{ maxWidth: 480 }}>
              {item.title || '(无标题)'}
            </Text>
            <Tag color={platformColor}>{PLATFORM_LABEL_MAP[item.platform]}</Tag>
            {item.publishedAt ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {dayjs(item.publishedAt).format('YYYY-MM-DD HH:mm')}
              </Text>
            ) : null}
          </Space>
        }
        description={
          <Space direction="vertical" size={4} style={{ width: '100%' }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              作者: {item.author || '未知'}
            </Text>
            <Paragraph
              ellipsis={{ rows: 2, expandable: true, symbol: '展开' }}
              style={{ marginBottom: 0, color: 'var(--text-secondary, #6B6A66)' }}
            >
              {item.content || '(无内容摘要)'}
            </Paragraph>
            {item.tags && item.tags.length > 0 ? (
              <Space size={4} wrap>
                {item.tags.slice(0, 8).map((tag) => (
                  <Tag key={tag} style={{ fontSize: 11 }}>
                    #{tag}
                  </Tag>
                ))}
              </Space>
            ) : null}
          </Space>
        }
      />
    </List.Item>
  );
});

export default SearchResultItem;
