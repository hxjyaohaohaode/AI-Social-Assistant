import React, { useEffect, useState, useCallback } from 'react';
import { App, Card, List, Tag, Typography, Button, Spin } from 'antd';
import { BulbOutlined, ReloadOutlined } from '@ant-design/icons';
import { getAiInsights } from '@/services/analytics';
import { parseOr, aiInsightsSchema } from '@/utils/schema-guard';
import type { AiInsightItem } from '@/services/analytics';

const { Paragraph } = Typography;

interface InsightItem {
  id: string;
  type: 'opportunity' | 'warning' | 'suggestion';
  title: string;
  content: string;
}

const typeColors: Record<string, string> = {
  opportunity: 'green',
  warning: 'orange',
  suggestion: 'blue',
};

const typeLabels: Record<string, string> = {
  opportunity: '机会',
  warning: '预警',
  suggestion: '建议',
};

const AIInsightPanel: React.FC = () => {
  const { message } = App.useApp();

  const [insights, setInsights] = useState<InsightItem[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchInsights = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getAiInsights();
      const items: AiInsightItem[] = parseOr(aiInsightsSchema, result.data, [], 'dashboard/ai-insights');
      setInsights(items.map((item, idx) => ({
        id: item.id ?? `insight-${idx}`,
        type: item.type,
        title: item.title,
        content: item.content,
      })));
    } catch {
      message.error('获取AI洞察数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInsights();
  }, [fetchInsights]);

  return (
    <Card
      title="AI智能洞察"
      extra={
        <Button type="text" icon={React.createElement(ReloadOutlined)} size="small" onClick={fetchInsights} loading={loading}>
          刷新
        </Button>
      }
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
      ) : (
        <List
          dataSource={insights}
          renderItem={(item) => (
            <List.Item>
              <List.Item.Meta
                avatar={<BulbOutlined style={{ fontSize: 20, color: typeColors[item.type] === 'green' ? 'var(--success-color)' : typeColors[item.type] === 'orange' ? 'var(--warning-color)' : 'var(--primary-color)' }} />}
                title={
                  <span>
                    <Tag color={typeColors[item.type]} style={{ marginRight: 8 }}>{typeLabels[item.type]}</Tag>
                    {item.title}
                  </span>
                }
                description={<Paragraph style={{ marginBottom: 4 }}>{item.content}</Paragraph>}
              />
            </List.Item>
          )}
        />
      )}
    </Card>
  );
};

export default AIInsightPanel;
