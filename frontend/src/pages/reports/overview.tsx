import React from 'react';
import { Row, Col } from 'antd';
import ReportSummaryCards from './components/ReportSummaryCards';
import AIInsightPanel from './components/AIInsightPanel';
import FollowersTrend from '../dashboard/components/FollowersTrend';
import { ScrollReveal } from '@/components/react-bits';

const ReportsOverviewPage: React.FC = () => {
  return (
    <div className="page-container">
      <Row gutter={[16, 16]}>
        <Col span={24}>
          <ScrollReveal delay={0.04}>
            <ReportSummaryCards />
          </ScrollReveal>
        </Col>
        <Col xs={24} lg={16}>
          <ScrollReveal delay={0.08}>
            <FollowersTrend />
          </ScrollReveal>
        </Col>
        <Col xs={24} lg={8}>
          <ScrollReveal delay={0.12}>
            <AIInsightPanel />
          </ScrollReveal>
        </Col>
      </Row>
    </div>
  );
};

export default ReportsOverviewPage;