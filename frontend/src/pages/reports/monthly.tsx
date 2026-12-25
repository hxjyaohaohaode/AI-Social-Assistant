import React, { useState } from 'react';
import { Card, Row, Col, Button, Space, App, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import ReportSummaryCards from './components/ReportSummaryCards';
import AIInsightPanel from './components/AIInsightPanel';
import FollowersTrend from '../dashboard/components/FollowersTrend';
import ContentRanking from '../dashboard/components/ContentRanking';
import PlatformDistribution from '../dashboard/components/PlatformDistribution';
import TypeWriter from '@/components/TypeWriter';
import { exportReportPdf } from '@/services/analytics';

const { Text } = Typography;

const MonthlyReportPage: React.FC = () => {
  const { message } = App.useApp();
  const [exporting, setExporting] = useState(false);

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      const blob = await exportReportPdf('monthly');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'monthly-report.pdf';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      message.success('月报 PDF 已开始下载');
    } catch {
      message.error('导出 PDF 失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="月报" speed={50} />}
        extra={
          <Space>
            <Text type="secondary" style={{ fontSize: 12 }}>展示最近 30 天数据</Text>
            <Button icon={React.createElement(DownloadOutlined)} loading={exporting} onClick={handleExportPdf}>导出PDF</Button>
          </Space>
        }
      >
        <Row gutter={[16, 16]}>
          <Col span={24}>
            <ReportSummaryCards />
          </Col>
          <Col xs={24} lg={16}>
            <FollowersTrend />
          </Col>
          <Col xs={24} lg={8}>
            <PlatformDistribution />
          </Col>
          <Col xs={24} lg={16}>
            <ContentRanking />
          </Col>
          <Col xs={24} lg={8}>
            <AIInsightPanel />
          </Col>
        </Row>
      </Card>
    </div>
  );
};

export default MonthlyReportPage;
