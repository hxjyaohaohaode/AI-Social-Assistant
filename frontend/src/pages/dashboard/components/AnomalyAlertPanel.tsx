import React, { useEffect, useState } from 'react';
import { Card, List, Tag, Typography, Badge } from 'antd';
import {
  WarningOutlined,
  InfoCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import { getAnomalies } from '@/services/analytics';
import type { AnomalyDataItem } from '@/types/dashboard';
import dayjs from 'dayjs';

const { Text } = Typography;

const severityConfig: Record<string, { color: string; icon: React.ReactNode }> = {
  // 修复：high（高严重度）应用红色，low（低严重度）用橙色，原代码语义反了
  high: { color: 'red', icon: React.createElement(WarningOutlined) },
  low: { color: 'orange', icon: React.createElement(CloseCircleOutlined) },
  info: { color: 'blue', icon: React.createElement(InfoCircleOutlined) },
};

function getAnomalySeverity(item: AnomalyDataItem, median: number): 'high' | 'low' | 'info' {
  const rate = item.s_engagement_rate ?? 0;
  if (rate >= median) return 'high';
  return 'low';
}

interface AnomalyAlertPanelProps {
  /** 父组件 focus 刷新信号，变化时触发重新拉取 */
  refreshTick?: number;
}

const AnomalyAlertPanel: React.FC<AnomalyAlertPanelProps> = ({ refreshTick }) => {
  const [alerts, setAlerts] = useState<AnomalyDataItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const result = await getAnomalies({ days: 7 });
        setAlerts(Array.isArray(result.data) ? result.data : []);
      } catch {
        setAlerts([]);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
    // focus 刷新由父组件通过 refreshTick 驱动，避免多个子组件各自监听 focus 造成事件风暴
  }, [refreshTick]);

  const rates = alerts.map((a) => a.s_engagement_rate ?? 0);
  const sorted = [...rates].sort((a, b) => a - b);
  const median = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 0;

  return (
    <Card title="异常告警">
      <List
        loading={loading}
        dataSource={alerts}
        renderItem={(item) => {
          const severity = getAnomalySeverity(item, median);
          const config = severityConfig[severity] || severityConfig.info;
          const rate = item.s_engagement_rate ?? 0;
          const isHigh = rate >= median;
          return (
            <List.Item>
              <List.Item.Meta
                avatar={<Badge dot offset={[-4, 4]}>{config.icon}</Badge>}
                title={
                  <span>
                    <Tag color={config.color} style={{ marginRight: 8 }}>
                      {isHigh ? '互动率偏高' : '互动率偏低'}
                    </Tag>
                    {item.c_title}
                  </span>
                }
                description={
                  <>
                    <Text type="secondary">
                      互动率：{(rate * 100).toFixed(1)}%
                    </Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {dayjs(item.s_updated_at).format('MM-DD HH:mm')}
                    </Text>
                  </>
                }
              />
            </List.Item>
          );
        }}
      />
    </Card>
  );
};

export default AnomalyAlertPanel;
