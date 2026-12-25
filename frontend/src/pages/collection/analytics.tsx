import React, { useEffect, useState } from 'react';
import { App, Card, Row, Col, Spin } from 'antd';
import TrendChart from './components/TrendChart';
import SentimentPieChart from './components/SentimentPieChart';
import { getCollectionTrend, getSentimentSummary } from '@/services/collection';

interface TrendItem {
  date: string;
  count: number;
}

interface SentimentSummary {
  total: number;
  platformBreakdown: Array<{ platform: string; count: number }>;
}

const CollectionAnalyticsPage: React.FC = () => {
  const { message } = App.useApp();

  const [trendData, setTrendData] = useState<TrendItem[]>([]);
  const [sentimentData, setSentimentData] = useState<SentimentSummary | undefined>();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const [trendRes, sentimentRes] = await Promise.all([
          getCollectionTrend(),
          getSentimentSummary(),
        ]);
        setTrendData(Array.isArray(trendRes.data) ? (trendRes.data as TrendItem[]) : []);
        setSentimentData(sentimentRes.data as SentimentSummary);
      } catch {
        message.error('获取分析数据失败');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  return (
    <div className="page-container">
      <Spin spinning={loading}>
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={16}>
            <Card title={<span className="title-fade-in">数据趋势</span>}>
              <TrendChart data={trendData} />
            </Card>
          </Col>
          <Col xs={24} lg={8}>
            <Card title={<span className="title-fade-in">情感分析</span>}>
              <SentimentPieChart data={sentimentData} />
            </Card>
          </Col>
        </Row>
      </Spin>
    </div>
  );
};

export default CollectionAnalyticsPage;
