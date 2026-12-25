import React, { useEffect, useState } from 'react';
import { App, Card, Row, Col, Spin } from 'antd';
import { getCollectionResults } from '@/services/collection';
import type { CollectedContent } from '@/services/collection';
import CompetitorCard from './components/CompetitorCard';

const CompetitorAnalysisPage: React.FC = () => {
  const { message } = App.useApp();

  const [competitors, setCompetitors] = useState<CollectedContent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const result = await getCollectionResults({ pageSize: 20 });
        setCompetitors(result.data?.items ?? []);
      } catch {
        message.error('获取竞品数据失败');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 100 }}><Spin size="large" /></div>;
  }

  return (
    <div className="page-container">
      <Card title={<span className="title-fade-in">对标分析</span>}>
        <Row gutter={[16, 16]}>
          {competitors.map((item) => (
            <Col xs={24} sm={12} lg={8} key={item.id}>
              <CompetitorCard data={item} />
            </Col>
          ))}
        </Row>
      </Card>
    </div>
  );
};

export default CompetitorAnalysisPage;
