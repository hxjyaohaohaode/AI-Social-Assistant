import React, { useEffect, useState } from 'react';
import { Card, Row, Col, Progress, Tag, Spin, Statistic } from 'antd';
import { getAccountHealth } from '@/services/analytics';
import type { AccountHealthSummary } from '@/types/dashboard';

const statusConfig: Record<string, { label: string; color: string }> = {
  active: { label: '活跃', color: 'green' },
  expired: { label: '过期', color: 'orange' },
  disabled: { label: '禁用', color: 'default' },
  banned: { label: '封禁', color: 'red' },
};

interface AccountHealthPanelProps {
  /** 父组件 focus 刷新信号，变化时触发重新拉取 */
  refreshTick?: number;
}

const AccountHealthPanel: React.FC<AccountHealthPanelProps> = ({ refreshTick }) => {
  const [data, setData] = useState<AccountHealthSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const result = await getAccountHealth();
        setData(result.data ?? null);
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
    // focus 刷新由父组件通过 refreshTick 驱动，避免多个子组件各自监听 focus 造成事件风暴
  }, [refreshTick]);

  const getHealthColor = (score: number): string => {
    if (score >= 80) return 'var(--success-color)';
    if (score >= 60) return 'var(--warning-color)';
    return 'var(--error-color)';
  };

  if (loading) {
    return (
      <Card title="账号健康度">
        <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
      </Card>
    );
  }

  if (!data) {
    return (
      <Card title="账号健康度">
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-tertiary)' }}>暂无数据</div>
      </Card>
    );
  }

  const statusItems = [
    { key: 'active', count: data.active },
    { key: 'expired', count: data.expired },
    { key: 'disabled', count: data.disabled },
    { key: 'banned', count: data.banned },
  ];

  return (
    <Card title="账号健康度" styles={{ body: { maxHeight: 400, overflow: 'auto' } }}>
      <div style={{ marginBottom: 16 }}>
        <Statistic title="总账号数" value={data.total} />
      </div>
      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 8, fontWeight: 500 }}>平均健康分</div>
        <Progress
          percent={data.avgHealthScore}
          strokeColor={getHealthColor(data.avgHealthScore)}
        />
      </div>
      <Row gutter={[8, 12]}>
        {statusItems.map((item) => {
          const config = statusConfig[item.key];
          return (
            <Col span={12} key={item.key}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Tag color={config.color}>{config.label}</Tag>
                <span style={{ fontWeight: 600 }}>{item.count}</span>
              </div>
            </Col>
          );
        })}
      </Row>
    </Card>
  );
};

export default AccountHealthPanel;
