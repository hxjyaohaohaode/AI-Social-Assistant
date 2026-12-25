import React, { useEffect, useState, useMemo } from 'react';
import { Card, Table, Tag, Empty } from 'antd';
import { getRanking } from '@/services/analytics';
import { parseOr, rankingItemsSchema } from '@/utils/schema-guard';
import type { RankingItem } from '@/types/dashboard';
import { CardSwap, Card as SwapCard } from '@/components/CardSwap';

const platformColors: Record<string, string> = {
  douyin: 'var(--accent-douyin)',
  xiaohongshu: 'var(--accent-xiaohongshu)',
  wechat_channel: 'var(--accent-wechat)',
};

const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

/**
 * 平台排名徽章色 —— 使用功能色而非纯硬色
 */
const rankBadgeColors = ['#C73E3E', '#8B6210', '#3D7A6E'];

interface ContentRankingProps {
  /** 父组件 focus 刷新信号，变化时触发重新拉取 */
  refreshTick?: number;
}

const ContentRanking: React.FC<ContentRankingProps> = ({ refreshTick }) => {
  const [data, setData] = useState<RankingItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const result = await getRanking({ limit: 10 });
        setData(parseOr(rankingItemsSchema, result.data, [], 'dashboard/ranking'));
      } catch {
        setData([]);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
    // focus 刷新由父组件通过 refreshTick 驱动，避免多个子组件各自监听 focus 造成事件风暴
  }, [refreshTick]);

  /**
   * Top 3 内容用于 CardSwap 3D 堆叠展示。
   * 设计意图：将表格中前三名数据"升维"为可交互的 3D 卡片，
   * 践行"内容即设计"——数据本身成为视觉主角，而非被表格框死。
   */
  const top3Cards = useMemo(() => {
    return data.slice(0, 3).map((item, idx) => ({
      item,
      rank: idx + 1,
    }));
  }, [data]);

  const columns = useMemo(() => ([
    { title: '排名', dataIndex: 'rank', key: 'rank', width: 60 },
    { title: '标题', dataIndex: 'title', key: 'title', ellipsis: true },
    {
      title: '平台',
      dataIndex: 'platform',
      key: 'platform',
      width: 100,
      render: (platform: string) => (
        <Tag color={platformColors[platform] || 'default'}>
          {platformLabels[platform] || platform}
        </Tag>
      ),
    },
    { title: '浏览量', dataIndex: 'views', key: 'views', width: 100, sorter: (a: RankingItem, b: RankingItem) => a.views - b.views },
    { title: '点赞', dataIndex: 'likes', key: 'likes', width: 80 },
    { title: '评论', dataIndex: 'comments', key: 'comments', width: 80 },
    { title: '分享', dataIndex: 'shares', key: 'shares', width: 80 },
    {
      title: '互动率',
      dataIndex: 'engagementRate',
      key: 'engagementRate',
      width: 100,
      render: (val: number) => `${(val * 100).toFixed(1)}%`,
    },
  ]), []);

  return (
    <Card title="内容排行 TOP10">
      {/* Top 3 内容 3D 卡片堆叠 —— 仅在有数据时渲染 */}
      {!loading && top3Cards.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 24, minHeight: 200 }}>
          <CardSwap
            width={300}
            height={180}
            cardDistance={40}
            verticalDistance={50}
            delay={5000}
            pauseOnHover
            skewAmount={5}
            easing="elastic"
          >
            {top3Cards.map(({ item, rank }) => (
              <SwapCard
                key={item.contentId}
                customClass="ranking-card"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  padding: 20,
                  borderRadius: 14,
                  background: 'var(--card-bg, #F5F3EF)',
                  boxShadow: 'var(--shadow-lg, 0 10px 15px rgba(26,26,30,0.06), 0 4px 6px rgba(26,26,30,0.03))',
                  border: '1px solid var(--divider-color, #E8E7E3)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      background: rankBadgeColors[rank - 1] || 'var(--primary-color, #4A6FA5)',
                      color: '#FAF9F7',
                      fontSize: 14,
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {rank}
                  </span>
                  <Tag
                    color={platformColors[item.platform] || 'default'}
                    style={{ margin: 0 }}
                  >
                    {platformLabels[item.platform] || item.platform}
                  </Tag>
                </div>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 600,
                    color: 'var(--text-color, #1A1A1E)',
                    lineHeight: 1.4,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    margin: '12px 0',
                  }}
                >
                  {item.title || '无标题内容'}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 13, color: 'var(--text-secondary, #6B6A66)' }}>
                    浏览 {(item.views ?? 0).toLocaleString()}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--primary-color, #4A6FA5)' }}>
                    互动率 {((item.engagementRate ?? 0) * 100).toFixed(1)}%
                  </span>
                </div>
              </SwapCard>
            ))}
          </CardSwap>
        </div>
      )}
      {loading ? (
        <Table
          columns={columns}
          dataSource={[]}
          rowKey="contentId"
          loading={loading}
          pagination={false}
          size="small"
        />
      ) : data.length === 0 ? (
        <Empty description="暂无排行数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : (
        <Table
          columns={columns}
          dataSource={data}
          rowKey="contentId"
          loading={loading}
          pagination={false}
          size="small"
        />
      )}
    </Card>
  );
};

export default ContentRanking;
