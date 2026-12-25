import React, { useEffect, useMemo, useState } from 'react';
import { Card, Table, Tag, Empty, Spin, Typography, Tooltip, InputNumber, Space, Button } from 'antd';
import { TrophyOutlined, ReloadOutlined } from '@ant-design/icons';
import { getCompetitor } from '@/services/analytics';
import type { CompetitorData, AnalyticsFilter } from '@/types/dashboard';

const { Text } = Typography;

const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  bilibili: 'B站',
};

const platformColors: Record<string, string> = {
  douyin: '#C73E3E',
  xiaohongshu: '#E85D5D',
  wechat_channel: '#3D7A6E',
  bilibili: '#4A6FA5',
};

interface CompetitorPanelProps {
  refreshTick?: number;
  /** Task 17.2: 筛选条件（时间/平台/账号/内容维度） */
  filters?: AnalyticsFilter;
}

/**
 * Task 17.1: 竞品对比分析面板
 *
 * 设计意图：
 *   展示 Top N 竞品账号的核心指标对比，识别市场位置。
 *   - 顶部：Top N 数量选择器（默认 10）
 *   - 中部：竞品账号表格（按平均互动率排序）
 *   - 列：排名/账号名/平台/播放/互动/粉丝/内容数/平均互动率
 *
 * 数据来源：
 *   后端基于 data_tracking_record 表按 accountId 聚合，按平均互动率倒序取 Top N。
 *   注意：此处"竞品"泛指矩阵内所有账号的对比，用于识别高表现账号特征。
 */
const CompetitorPanel: React.FC<CompetitorPanelProps> = ({ refreshTick, filters }) => {
  const [data, setData] = useState<CompetitorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [topN, setTopN] = useState(10);

  const fetchData = async (n: number) => {
    setLoading(true);
    try {
      const result = await getCompetitor({ ...filters, topN: n });
      setData(result.data ?? null);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData(topN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick, filters]);

  /**
   * 表格列定义
   */
  const columns = useMemo(
    () => [
      {
        title: '排名',
        key: 'rank',
        width: 60,
        render: (_: unknown, __: unknown, idx: number) => {
          const rank = idx + 1;
          const colors = ['#C73E3E', '#8B6210', '#3D7A6E'];
          const color = rank <= 3 ? colors[rank - 1] : 'var(--text-secondary, #6B6A66)';
          return (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 24,
                height: 24,
                borderRadius: '50%',
                background: rank <= 3 ? color : 'var(--card-bg, #F5F3EF)',
                color: rank <= 3 ? '#FAF9F7' : color,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {rank}
            </span>
          );
        },
      },
      {
        title: '账号',
        dataIndex: 'accountName',
        key: 'accountName',
        ellipsis: true,
        render: (name: string, record: { accountId: string }) => (
          <Tooltip title={name || record.accountId}>
            <Text strong>{name || `账号 ${record.accountId.slice(0, 8)}`}</Text>
          </Tooltip>
        ),
      },
      {
        title: '平台',
        dataIndex: 'platform',
        key: 'platform',
        width: 90,
        render: (platform: string) => (
          <Tag color={platformColors[platform] || '#4A6FA5'}>
            {platformLabels[platform] || platform}
          </Tag>
        ),
      },
      {
        title: '播放',
        dataIndex: 'plays',
        key: 'plays',
        width: 100,
        align: 'right' as const,
        sorter: (a: { plays: number }, b: { plays: number }) => a.plays - b.plays,
        render: (v: number) => formatNumber(v),
      },
      {
        title: '互动',
        dataIndex: 'engagement',
        key: 'engagement',
        width: 100,
        align: 'right' as const,
        sorter: (a: { engagement: number }, b: { engagement: number }) => a.engagement - b.engagement,
        render: (v: number) => formatNumber(v),
      },
      {
        title: '粉丝',
        dataIndex: 'followers',
        key: 'followers',
        width: 100,
        align: 'right' as const,
        sorter: (a: { followers: number }, b: { followers: number }) => a.followers - b.followers,
        render: (v: number) => formatNumber(v),
      },
      {
        title: '内容数',
        dataIndex: 'contentCount',
        key: 'contentCount',
        width: 80,
        align: 'right' as const,
      },
      {
        title: '平均互动率',
        dataIndex: 'avgEngagementRate',
        key: 'avgEngagementRate',
        width: 120,
        align: 'right' as const,
        sorter: (a: { avgEngagementRate: number }, b: { avgEngagementRate: number }) =>
          a.avgEngagementRate - b.avgEngagementRate,
        defaultSortOrder: 'descend' as const,
        render: (val: number) => (
          <Text strong style={{ color: 'var(--accent-blue, #4A6FA5)' }}>
            {(val * 100).toFixed(2)}%
          </Text>
        ),
      },
    ],
    [],
  );

  return (
    <Card
      title={
        <Space>
          <TrophyOutlined style={{ color: 'var(--accent-amber, #8B6210)' }} />
          <span>竞品账号对比</span>
        </Space>
      }
      extra={
        <Space>
          <Text type="secondary" style={{ fontSize: 12 }}>Top</Text>
          <InputNumber
            min={5}
            max={50}
            value={topN}
            onChange={(v) => v && setTopN(v)}
            size="small"
            style={{ width: 60 }}
          />
          <Button
            size="small"
            icon={<ReloadOutlined />}
            onClick={() => fetchData(topN)}
            loading={loading}
          >
            刷新
          </Button>
        </Space>
      }
    >
      <Spin spinning={loading}>
        {data && data.accounts.length > 0 ? (
          <Table
            rowKey="accountId"
            columns={columns}
            dataSource={data.accounts}
            size="small"
            pagination={false}
            scroll={{ x: 760 }}
          />
        ) : (
          <Empty description="暂无竞品对比数据" image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ padding: 40 }} />
        )}
      </Spin>
    </Card>
  );
};

/**
 * 数字格式化：超过 10000 显示为 w（万），超过 1000 显示为 k
 */
function formatNumber(value: number): string {
  if (value >= 10000) return `${(value / 10000).toFixed(1)}w`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value ?? 0);
}

export default CompetitorPanel;
