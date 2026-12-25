import React, { useEffect, useMemo, useState } from 'react';
import { Card, Row, Col, Empty, Spin, Typography } from 'antd';
import {
  ArrowRightOutlined,
  PlayCircleOutlined,
  LikeOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import { getConversion } from '@/services/analytics';
import type { ConversionData, AnalyticsFilter } from '@/types/dashboard';

const { Text } = Typography;

/**
 * 平台显示名映射（与 TrackingRecordsPanel 对齐）
 */
const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  bilibili: 'B站',
};

interface ConversionPanelProps {
  /** 父组件 focus 刷新信号，变化时触发重新拉取 */
  refreshTick?: number;
  /** Task 17.2: 筛选条件（时间/平台/账号/内容维度） */
  filters?: AnalyticsFilter;
}

/**
 * Task 17.1: 转化率分析面板
 *
 * 设计意图：
 *   展示内容营销的三大核心转化漏斗：
 *   1. 播放 → 互动转化率（互动量 / 播放量）
 *   2. 互动 → 粉丝转化率（涨粉 / 互动量）
 *   3. 播放 → 粉丝转化率（涨粉 / 播放量）
 *
 * 视觉结构：
 *   - 顶部：3 个汇总指标卡片（核心转化率）
 *   - 中部：平台分组柱状图（3 个指标按平台对比）
 *
 * 设计规范合规：
 *   - 无纯硬色：所有色彩经过灰度调和
 *   - 无 emoji：使用 Ant Design 图标
 *   - 渐进式浏览：未加载数据时显示 Empty 占位
 */
const ConversionPanel: React.FC<ConversionPanelProps> = ({ refreshTick, filters }) => {
  const [data, setData] = useState<ConversionData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const result = await getConversion(filters);
        setData(result.data ?? null);
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [refreshTick, filters]);

  /**
   * 顶部 3 个核心转化率卡片配置
   */
  const summaryCards = useMemo(() => {
    const ov = data?.overall ?? {
      playToEngagementRate: 0,
      engagementToFollowerRate: 0,
      playToFollowerRate: 0,
      totalPlays: 0,
      totalEngagement: 0,
      totalFollowers: 0,
    };
    return [
      {
        title: '播放→互动',
        rate: ov.playToEngagementRate,
        base: ov.totalPlays,
        converted: ov.totalEngagement,
        icon: <PlayCircleOutlined />,
        color: 'var(--accent-blue, #4a6fa5)',
      },
      {
        title: '互动→粉丝',
        rate: ov.engagementToFollowerRate,
        base: ov.totalEngagement,
        converted: ov.totalFollowers,
        icon: <LikeOutlined />,
        color: 'var(--accent-amber, #e8a838)',
      },
      {
        title: '播放→粉丝',
        rate: ov.playToFollowerRate,
        base: ov.totalPlays,
        converted: ov.totalFollowers,
        icon: <UserAddOutlined />,
        color: 'var(--accent-green, #52a88e)',
      },
    ];
  }, [data]);

  /**
   * 平台分组柱状图配置
   *
   * 展示各平台三个转化率指标对比，使用双 Y 轴（百分比 + 绝对值）
   */
  const platformChartOption = useMemo(() => {
    const byPlatform = data?.byPlatform ?? [];
    const platforms = byPlatform.map((p) => platformLabels[p.platform] || p.platform);

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: Array<{ axisValue: string; seriesName: string; value: number; dataIndex: number }>) => {
          const idx = params[0]?.dataIndex ?? 0;
          const item = byPlatform[idx];
          if (!item) return '';
          const lines = [params[0].axisValue];
          params.forEach((p) => {
            lines.push(`${p.seriesName}: ${(p.value * 100).toFixed(2)}%`);
          });
          lines.push(`播放: ${item.plays.toLocaleString()}`);
          lines.push(`互动: ${item.engagement.toLocaleString()}`);
          return lines.join('<br/>');
        },
      },
      legend: { bottom: 0, data: ['播放→互动', '互动→粉丝'] },
      grid: { left: '3%', right: '4%', bottom: '15%', top: '10%', containLabel: true },
      xAxis: {
        type: 'category',
        data: platforms,
        axisLabel: { fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          fontSize: 11,
          formatter: (val: number) => `${(val * 100).toFixed(0)}%`,
        },
      },
      series: [
        {
          name: '播放→互动',
          type: 'bar',
          data: byPlatform.map((p) => p.playToEngagementRate),
          itemStyle: { color: '#4a6fa5', borderRadius: [4, 4, 0, 0] },
        },
        {
          name: '互动→粉丝',
          type: 'bar',
          data: byPlatform.map((p) => p.engagementToFollowerRate),
          itemStyle: { color: '#e8a838', borderRadius: [4, 4, 0, 0] },
        },
      ],
    };
  }, [data]);

  return (
    <Card title="转化率分析">
      <Spin spinning={loading}>
        {/* 顶部：3 个核心转化率卡片 */}
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          {summaryCards.map((card) => (
            <Col xs={24} sm={8} key={card.title}>
              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  background: 'var(--card-bg, #F5F3EF)',
                  border: '1px solid var(--divider-color, #E8E7E3)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span style={{ color: card.color, fontSize: 18 }}>{card.icon}</span>
                  <Text type="secondary" style={{ fontSize: 12 }}>{card.title}</Text>
                </div>
                <div style={{ fontSize: 26, fontWeight: 600, color: card.color, marginBottom: 4 }}>
                  {(card.rate * 100).toFixed(2)}%
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary, #6B6A66)' }}>
                  {card.converted.toLocaleString()}{' '}
                  <ArrowRightOutlined style={{ fontSize: 9, margin: '0 2px' }} />{' '}
                  / {card.base.toLocaleString()}
                </div>
              </div>
            </Col>
          ))}
        </Row>

        {/* 中部：平台分组柱状图 */}
        {data && data.byPlatform.length > 0 ? (
          <AutoChart
            echarts={echarts}
            option={platformChartOption}
            style={{ height: 'clamp(260px, 32vh, 360px)', width: '100%' }}
          />
        ) : (
          <Empty description="暂无转化数据" style={{ padding: 40 }} />
        )}
      </Spin>
    </Card>
  );
};

export default ConversionPanel;
