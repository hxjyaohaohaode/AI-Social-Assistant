import React, { useEffect, useState, useCallback, useRef } from 'react';
import { App, Alert, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { TriangleAlert } from 'lucide-react';
import { getAccounts, getFallbackEvents } from '@/services/matrix';
import type { PlatformAccount } from '@/types/account';
import type { FallbackEventItem as MatrixFallbackEventItem } from '@/services/matrix';
import { useWebSocket } from '@/hooks/useWebSocket';
import HealthOverviewCards, { type ActiveTrend } from './components/HealthOverviewCards';
import HealthRadarPanel from './components/HealthRadarPanel';
import OperationLogTable from './components/OperationLogTable';
import './monitoring.less';

/** 修复5：监控页轮询间隔（30 秒） */
const MONITORING_POLL_INTERVAL_MS = 30 * 1000;

/** Task 3.4：账号矩阵兜底事件拉取条数（最近 20 条降级/改派/冷却/挂起） */
const FALLBACK_EVENTS_LIMIT = 20;

/** 兜底事件状态 → 展示标签（功能色浅底/深字两档，无 emoji，遵循界面规范 2.5） */
const FALLBACK_STATUS_LABELS: Record<string, { text: string; bg: string; fg: string }> = {
  triggered: { text: '降级', bg: 'rgba(212, 165, 116, 0.12)', fg: '#8b6210' },
  recovered: { text: '恢复', bg: 'rgba(111, 175, 155, 0.12)', fg: '#3d7a6e' },
  failed: { text: '失败', bg: 'rgba(232, 93, 93, 0.12)', fg: '#c73e3e' },
};

/** 时间格式化（防御畸形日期：解析失败显示 "-"） */
function formatEventTime(value: string | null): string {
  if (!value) return '-';
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return '-';
  return new Date(ts).toLocaleString('zh-CN', { hour12: false });
}

/** 是否今日（本地时区，防御畸形日期） */
function isToday(value: string): boolean {
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return false;
  const d = new Date(ts);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

const MatrixMonitoringPage: React.FC = () => {
  const { message } = App.useApp();

  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [fallbackEvents, setFallbackEvents] = useState<MatrixFallbackEventItem[]>([]);
  // 缺陷清剿任务 6：loading 消费——数据未到时子组件渲染骨架统计位（loading 数据逻辑零改动）
  const [loading, setLoading] = useState(true);
  // 健康账号趋势（纯展示层派生态）：较上一次轮询/WS 推送的变化量
  const [activeTrend, setActiveTrend] = useState<ActiveTrend | null>(null);
  const prevActiveRef = useRef<number | null>(null);
  const baselineReadyRef = useRef(false);

  const fetchData = useCallback(async () => {
    try {
      const result = await getAccounts();
      const items = result.data?.items ?? (Array.isArray(result.data) ? result.data : []);
      setAccounts(items);
    } catch {
      message.error('获取账号数据失败');
    } finally {
      setLoading(false);
    }
    // Task 3.4：兜底事件与账号数据互不阻断（单侧失败不影响另一侧展示）
    try {
      const eventsResult = await getFallbackEvents({ limit: FALLBACK_EVENTS_LIMIT });
      setFallbackEvents(eventsResult.data?.items ?? []);
    } catch {
      // 兜底事件拉取失败静默降级（保留上次数据，不打扰账号监控主视角）
    }
  }, [message]);

  useEffect(() => {
    fetchData();

    // 修复5：30 秒间隔轮询，实时刷新监控数据
    const pollTimer = setInterval(fetchData, MONITORING_POLL_INTERVAL_MS);
    const handleFocus = () => fetchData();
    window.addEventListener('focus', handleFocus);
    return () => {
      clearInterval(pollTimer);
      window.removeEventListener('focus', handleFocus);
    };
  }, [fetchData]);

  // 修复5：订阅 WebSocket 'account:health-update' 事件，收到健康检查结果后立即刷新
  useWebSocket({
    onMessage: (event: string) => {
      if (event === 'account:health-update') {
        fetchData();
      }
    },
  });

  // 趋势微标派生：首屏数据仅建立基线，此后每次 accounts 变化计算升降（不触碰数据流）
  useEffect(() => {
    if (loading) return;
    const nextActive = accounts.filter((a) => a.accountStatus === 'active').length;
    if (!baselineReadyRef.current) {
      baselineReadyRef.current = true;
      prevActiveRef.current = nextActive;
      return;
    }
    const prev = prevActiveRef.current;
    if (prev !== null && prev !== nextActive) {
      setActiveTrend({
        dir: nextActive > prev ? 'up' : 'down',
        delta: Math.abs(nextActive - prev),
      });
    } else {
      setActiveTrend({ dir: 'flat', delta: 0 });
    }
    prevActiveRef.current = nextActive;
  }, [accounts, loading]);

  const expiredAccounts = accounts.filter((a) => a.accountStatus === 'expired');
  const triggeredEvents = fallbackEvents.filter((e) => e.status === 'triggered');
  const todayFallbackCount = triggeredEvents.filter((e) => isToday(e.createdAt)).length;

  // Task 3.4：兜底事件列定义（轻量表格，无边框，浅色）
  const fallbackEventColumns: ColumnsType<MatrixFallbackEventItem> = [
    {
      title: '时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 170,
      render: (value: string | null) => formatEventTime(value),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 80,
      render: (status: string) => {
        const label = FALLBACK_STATUS_LABELS[status] ?? { text: status, bg: 'var(--color-bg-elevated)', fg: 'var(--color-text-secondary)' };
        return (
          <span
            style={{
              display: 'inline-block',
              padding: '1px 8px',
              borderRadius: 999,
              fontSize: 12,
              background: label.bg,
              color: label.fg,
            }}
          >
            {label.text}
          </span>
        );
      },
    },
    {
      title: '通道',
      dataIndex: 'channel',
      key: 'channel',
      width: 180,
      render: (channel: string, record: MatrixFallbackEventItem) =>
        record.fallbackChannel ? `${channel} → ${record.fallbackChannel}` : channel,
    },
    {
      title: '原因',
      dataIndex: 'reason',
      key: 'reason',
      ellipsis: true,
    },
  ];

  return (
    <div className="page-container">
      {/* 非对称 Bento 总览 + 健康雷达（1 大 3 小错落 + 雷达氛围锚点） */}
      <div className="monitoring-layout">
        <HealthOverviewCards
          loading={loading}
          accounts={accounts}
          todayFallbackCount={todayFallbackCount}
          triggeredCount={triggeredEvents.length}
          alertCount={expiredAccounts.length}
          activeTrend={activeTrend}
        />
        <HealthRadarPanel loading={loading} accounts={accounts} />
      </div>
      {/* 修复4：Cookie 即将过期/已过期告警，当存在 expired 账号时展示明细 */}
      {expiredAccounts.length > 0 && (
        <Alert
          style={{ marginBottom: 14, borderRadius: 12 }}
          type="warning"
          showIcon
          icon={<TriangleAlert size={16} color="#8b6210" />}
          message={`检测到 ${expiredAccounts.length} 个账号凭证已过期`}
          description={expiredAccounts
            .map((a) => `${a.displayName || a.platformUsername || a.id}（${a.platform}）`)
            .join('、')}
        />
      )}
      {/* Task 3.4：账号矩阵兜底视角——最近降级/改派/冷却/挂起事件（fallback_events） */}
      <section className="monitoring-section">
        <div className="monitoring-section__title title-fade-in">账号兜底事件</div>
        <Table<MatrixFallbackEventItem>
          className="monitoring-events-table"
          size="small"
          rowKey="id"
          columns={fallbackEventColumns}
          dataSource={fallbackEvents}
          pagination={false}
          loading={loading}
          locale={{ emptyText: '暂无兜底事件（账号矩阵运行正常）' }}
        />
      </section>
      <section className="monitoring-section">
        <div className="monitoring-section__title title-fade-in">操作日志</div>
        <OperationLogTable />
      </section>
    </div>
  );
};

export default MatrixMonitoringPage;
