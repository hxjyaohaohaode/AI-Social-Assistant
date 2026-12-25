import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Card, Row, Col, Empty, Spin, Table, Typography } from 'antd';
import {
  PlayCircleOutlined,
  LikeOutlined,
  MessageOutlined,
  ShareAltOutlined,
  StarOutlined,
  UserAddOutlined,
} from '@ant-design/icons';
import AutoChart from '@/components/charts/AutoChart';
import { echarts } from '@/lib/echartsSetup';
import { getTrackingRecords, getTrackingOverview } from '@/services/analytics';
import type {
  DataTrackingRecord,
  TrackingOverview,
  AnalyticsResult,
} from '@/types/dashboard';
import {
  platformLabels,
  formatNumber,
  TRACKING_POLL_INTERVAL,
} from './trackingRecordsUtils';
import { buildTrackingColumns } from './trackingRecordsColumns';

const { Text } = Typography;

/**
 * Task 7.3: 数据追踪记录面板
 *
 * 设计意图：
 *   打通"发布 → 数据回传"链路的前端展示环节。
 *   - 顶部：6 个汇总指标卡片（总播放/点赞/评论/转发/收藏/涨粉）
 *   - 中部：按平台分组的柱状图（播放量 vs 互动量）
 *   - 底部：追踪记录明细表格（按发布时间倒序）
 *
 * P0-09 适配：
 *   - 后端返回 AnalyticsResult<TrackingOverview>，data 可能为 null
 *   - partial=true 时顶部展示"部分数据不可用"横幅（柔和琥珀色，遵循设计规范）
 *   - data=null 时指标卡片展示"数据不可用"占位（非 0）
 *
 * 轮询机制：
 *   - 内部每 5 分钟（TRACKING_POLL_INTERVAL）自动拉取最新数据
 *   - 同时支持父组件通过 refreshTick 信号触发即时刷新
 *   - 轮询在组件卸载时自动清理，避免内存泄漏
 */
interface TrackingRecordsPanelProps {
  /** 父组件 focus 刷新信号，变化时触发重新拉取 */
  refreshTick?: number;
}

/**
 * 从 AnalyticsResult 响应中提取 TrackingOverview 与 partial 信息
 * 设计意图：统一处理 ApiResponse<AnalyticsResult<T>> 的嵌套解包
 */
function extractTrackingResult(
  raw: unknown,
): { overview: TrackingOverview | null; partial: boolean; affected?: string[] } {
  if (!raw || typeof raw !== 'object') {
    return { overview: null, partial: false };
  }
  const resp = raw as { data?: AnalyticsResult<TrackingOverview> };
  const result = resp.data;
  if (!result || typeof result !== 'object') {
    return { overview: null, partial: false };
  }
  return {
    overview: result.data ?? null,
    partial: result.partial ?? false,
    affected: result.affectedDimensions,
  };
}

const TrackingRecordsPanel: React.FC<TrackingRecordsPanelProps> = ({ refreshTick }) => {
  const [overview, setOverview] = useState<TrackingOverview | null>(null);
  const [records, setRecords] = useState<DataTrackingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [partial, setPartial] = useState(false);
  const [affectedDims, setAffectedDims] = useState<string[] | undefined>(undefined);

  /**
   * 并行拉取追踪汇总与记录列表
   *
   * 设计意图：
   *   - 汇总数据用于顶部 6 个指标卡片与平台柱状图
   *   - 记录列表用于底部明细表格
   *   - 两个请求无依赖关系，使用 Promise.allSettled 并行执行
   *   - 任一请求失败不影响另一个的展示，提升容错性
   *   - P0-09: 汇总响应为 AnalyticsResult，需解包并提取 partial 标记
   */
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [overviewRes, recordsRes] = await Promise.allSettled([
        getTrackingOverview(),
        getTrackingRecords({ page: 1, pageSize: 20 }),
      ]);

      if (overviewRes.status === 'fulfilled') {
        const extracted = extractTrackingResult(overviewRes.value);
        setOverview(extracted.overview);
        setPartial(extracted.partial);
        setAffectedDims(extracted.affected);
      } else {
        setOverview(null);
        setPartial(false);
        setAffectedDims(undefined);
      }

      if (recordsRes.status === 'fulfilled') {
        const payload = recordsRes.value.data;
        setRecords(payload?.items ?? []);
      } else {
        setRecords([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  /** 初始加载 + 父组件 refreshTick 触发的即时刷新 */
  useEffect(() => {
    fetchData();
  }, [fetchData, refreshTick]);

  /**
   * 5 分钟轮询机制（Task 7.3 要求）
   *
   * 设计意图：
   *   - 后端定时任务每 30 分钟拉取平台数据更新追踪记录
   *   - 前端每 5 分钟轮询一次，确保用户看到的数据不超过 5 分钟延迟
   *   - 使用 setInterval + cleanup 模式，组件卸载时自动停止轮询
   *   - 轮询期间不显示 loading 态，避免界面闪烁（静默刷新）
   */
  useEffect(() => {
    const timer = setInterval(() => {
      // 静默刷新：不触发 loading 态，避免界面闪烁
      Promise.allSettled([getTrackingOverview(), getTrackingRecords({ page: 1, pageSize: 20 })])
        .then(([overviewRes, recordsRes]) => {
          if (overviewRes.status === 'fulfilled') {
            const extracted = extractTrackingResult(overviewRes.value);
            setOverview(extracted.overview);
            setPartial(extracted.partial);
            setAffectedDims(extracted.affected);
          }
          if (recordsRes.status === 'fulfilled') {
            const payload = recordsRes.value.data;
            setRecords(payload?.items ?? []);
          }
        })
        .catch(() => {
          // 静默失败：轮询失败不提示用户，避免干扰
        });
    }, TRACKING_POLL_INTERVAL);

    return () => clearInterval(timer);
  }, []);

  /**
   * 平台柱状图配置
   *
   * 展示各平台的播放量与互动量对比，使用双系列柱状图。
   * 互动量 = likes + comments + shares + saves
   */
  const platformChartOption = useMemo(() => {
    const byPlatform = overview?.byPlatform ?? [];
    const platforms = byPlatform.map((p) => platformLabels[p.platform] || p.platform);
    const playsData = byPlatform.map((p) => p.plays);
    const engagementData = byPlatform.map((p) => p.engagement);

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      legend: { bottom: 0, data: ['播放量', '互动量'] },
      grid: { left: '3%', right: '4%', bottom: '15%', top: '10%', containLabel: true },
      xAxis: {
        type: 'category',
        data: platforms,
        axisLabel: { fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { fontSize: 11 },
      },
      series: [
        {
          name: '播放量',
          type: 'bar',
          data: playsData,
          itemStyle: { color: '#4a6fa5', borderRadius: [4, 4, 0, 0] },
        },
        {
          name: '互动量',
          type: 'bar',
          data: engagementData,
          itemStyle: { color: '#e8a838', borderRadius: [4, 4, 0, 0] },
        },
      ],
    };
  }, [overview]);

  /** 汇总指标卡片配置 — P0-09: overview 为 null 时展示"数据不可用"而非 0 */
  const summaryCards = useMemo(() => {
    const ov = overview;
    const unavailable = !loading && ov === null;
    return [
      { title: '总播放量', value: ov?.totalPlays, icon: <PlayCircleOutlined />, color: 'var(--accent-blue, #4a6fa5)', unavailable },
      { title: '总点赞', value: ov?.totalLikes, icon: <LikeOutlined />, color: 'var(--accent-amber, #e8a838)', unavailable },
      { title: '总评论', value: ov?.totalComments, icon: <MessageOutlined />, color: 'var(--accent-green, #52a88e)', unavailable },
      { title: '总转发', value: ov?.totalShares, icon: <ShareAltOutlined />, color: 'var(--accent-purple, #8b5cf6)', unavailable },
      { title: '总收藏', value: ov?.totalSaves, icon: <StarOutlined />, color: 'var(--accent-amber, #d97706)', unavailable },
      { title: '总涨粉', value: ov?.totalFollowers, icon: <UserAddOutlined />, color: 'var(--accent-blue, #3b82f6)', unavailable },
    ];
  }, [overview, loading]);

  /** 表格列定义（抽离到 trackingRecordsColumns.tsx） */
  const columns = useMemo(() => buildTrackingColumns(), []);

  return (
    <div style={{ marginBottom: 16 }}>
      {/* P0-09: partial 横幅 — 柔和琥珀色，无边框，极简扁平质感（遵循设计规范 2.5/4.6/7.1） */}
      {partial && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 16px',
            marginBottom: 12,
            background: 'rgba(232, 168, 56, 0.10)',
            borderRadius: 8,
            color: '#B8860B',
            fontSize: 13,
          }}
        >
          <span style={{ fontWeight: 500 }}>部分数据不可用</span>
          {affectedDims && affectedDims.length > 0 && (
            <span style={{ opacity: 0.75 }}>
              受影响平台: {affectedDims.join('、')}
            </span>
          )}
        </div>
      )}

      {/* 顶部：6 个汇总指标卡片 */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        {summaryCards.map((card) => (
          <Col xs={12} sm={8} md={4} key={card.title}>
            <Card className="statistic-card" hoverable styles={{ body: { padding: 16 } }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ color: card.color, fontSize: 16 }}>{card.icon}</span>
                <Text type="secondary" style={{ fontSize: 12 }}>{card.title}</Text>
              </div>
              {card.unavailable ? (
                <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-tertiary, #8E8D89)' }}>
                  数据不可用
                </div>
              ) : (
                <div style={{ fontSize: 22, fontWeight: 600, color: card.color }}>
                  {formatNumber(card.value ?? 0)}
                </div>
              )}
            </Card>
          </Col>
        ))}
      </Row>

      <Row gutter={[16, 16]}>
        {/* 中部：平台分布柱状图 */}
        <Col xs={24} lg={10}>
          <Card
            title="平台数据分布"
            styles={{ body: { padding: 16 } }}
            style={{ height: '100%' }}
          >
            <Spin spinning={loading}>
              {overview && overview.byPlatform.length > 0 ? (
                <AutoChart
                  echarts={echarts}
                  option={platformChartOption}
                  style={{ height: 'clamp(260px, 32vh, 360px)', width: '100%' }}
                />
              ) : (
                <Empty description={overview === null && !loading ? '数据不可用' : '暂无平台数据'} style={{ padding: 40 }} />
              )}
            </Spin>
          </Card>
        </Col>

        {/* 底部：追踪记录明细表格 */}
        <Col xs={24} lg={14}>
          <Card
            title={`追踪记录明细${overview ? `（共 ${overview.totalRecords} 条）` : ''}`}
            styles={{ body: { padding: 16 } }}
            style={{ height: '100%' }}
          >
            <Spin spinning={loading}>
              <Table
                rowKey="id"
                columns={columns}
                dataSource={records}
                size="small"
                pagination={{ pageSize: 8, size: 'small', showSizeChanger: false }}
                scroll={{ x: 760 }}
                locale={{ emptyText: <Empty description="暂无追踪记录" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
              />
            </Spin>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default TrackingRecordsPanel;
