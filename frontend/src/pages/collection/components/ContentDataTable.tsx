import React, { useMemo } from 'react';
import { Table, Tag, Avatar, Typography, Space, Button, Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import {
  EyeOutlined, HeartOutlined, MessageOutlined,
  BulbOutlined, RobotOutlined, PictureOutlined, VideoCameraOutlined, FileTextOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { CollectedContent } from '@/services/collection';
import dayjs from 'dayjs';

const { Text } = Typography;

interface ContentDataTableProps {
  data: CollectedContent[];
  loading: boolean;
}

/**
 * 采集内容数据表
 * 字段对齐：authorName 为可选；metrics 为 Record<string, unknown>，需安全转换为数字。
 * 链路打通（Task 9.1）：每条记录新增"用于选题 / 用于创作"快捷入口，跳转时通过 URL 参数传递采集记录 ID。
 */
const toNumber = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

const ContentDataTable: React.FC<ContentDataTableProps> = ({ data, loading }) => {
  const navigate = useNavigate();

  const handleUseForTopic = (record: CollectedContent) => {
    navigate(`/topic-planner?fromCollection=${encodeURIComponent(record.id)}`);
  };

  const handleUseForCreation = (record: CollectedContent, target: 'image' | 'video' | 'copy') => {
    // 路由对齐 .umirc.ts：图片创作走 /content/ai-image，视频创作走 /content/ai-video；
    // 文案创作无独立路由，复用通用创作入口 /content/create，并通过 query 参数标记 contentType=article。
    const fromCollection = encodeURIComponent(record.id);
    if (target === 'image') {
      navigate(`/content/ai-image?fromCollection=${fromCollection}`);
    } else if (target === 'video') {
      navigate(`/content/ai-video?fromCollection=${fromCollection}`);
    } else {
      navigate(`/content/create?fromCollection=${fromCollection}&contentType=article`);
    }
  };

  const columns = useMemo(() => ([
    {
      title: '作者',
      key: 'author',
      width: 150,
      render: (_: unknown, record: CollectedContent) => {
        const authorName = record.authorName || '匿名作者';
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Avatar size="small" src={record.authorAvatar}>{authorName.charAt(0) || '?'}</Avatar>
            <Text ellipsis style={{ maxWidth: 80 }}>{authorName}</Text>
          </div>
        );
      },
    },
    {
      title: '标题',
      dataIndex: 'title',
      key: 'title',
      ellipsis: true,
    },
    {
      title: '平台',
      dataIndex: 'platform',
      key: 'platform',
      width: 80,
      render: (p: string) => <Tag>{p}</Tag>,
    },
    {
      title: '类型',
      dataIndex: 'mediaType',
      key: 'mediaType',
      width: 80,
      render: (t: string) => <Tag color="blue">{t || '-'}</Tag>,
    },
    {
      title: '互动数据',
      key: 'metrics',
      width: 200,
      render: (_: unknown, record: CollectedContent) => {
        const m = record.metrics || {};
        return (
          <Space size={12} style={{ fontSize: 12 }}>
            <span><EyeOutlined /> {toNumber(m.views)}</span>
            <span><HeartOutlined /> {toNumber(m.likes)}</span>
            <span><MessageOutlined /> {toNumber(m.comments)}</span>
          </Space>
        );
      },
    },
    {
      title: '发布时间',
      dataIndex: 'publishTime',
      key: 'publishTime',
      width: 140,
      render: (v: string) => v ? dayjs(v).format('YYYY-MM-DD HH:mm') : '-',
    },
    {
      title: '操作',
      key: 'action',
      width: 200,
      fixed: 'right' as const,
      render: (_: unknown, record: CollectedContent) => {
        // "用于创作"下拉菜单：图片 / 视频 / 文案三种创作入口
        const creationMenuItems: MenuProps['items'] = [
          { key: 'image', icon: <PictureOutlined />, label: '图片创作' },
          { key: 'video', icon: <VideoCameraOutlined />, label: '视频创作' },
          { key: 'copy', icon: <FileTextOutlined />, label: '文案创作' },
        ];
        const onCreationMenuClick: MenuProps['onClick'] = ({ key }) => {
          handleUseForCreation(record, key as 'image' | 'video' | 'copy');
        };
        return (
          <Space size={4}>
            <Button
              size="small"
              type="link"
              icon={<BulbOutlined />}
              onClick={() => handleUseForTopic(record)}
            >
              用于选题
            </Button>
            <Dropdown
              menu={{ items: creationMenuItems, onClick: onCreationMenuClick }}
              trigger={['click']}
              placement="bottomRight"
            >
              <Button size="small" type="link" icon={<RobotOutlined />}>
                用于创作
              </Button>
            </Dropdown>
          </Space>
        );
      },
    },
  ]), [navigate]);

  return (
    <Table
      columns={columns}
      dataSource={data}
      rowKey="id"
      loading={loading}
      pagination={{ pageSize: 20 }}
      size="small"
      scroll={{ x: 1100 }}
    />
  );
};

export default ContentDataTable;
