import React from 'react';
import { Card, Row, Col, Statistic } from 'antd';
import { RadarChartOutlined, UserSwitchOutlined } from '@ant-design/icons';
import type { LeadStatistics } from '@/types/leads';
import { safeArray } from '@/utils/schema-guard';

interface LeadStatsCardsProps {
  stats: LeadStatistics | null;
}

/**
 * 线索统计看板。
 * 设计意图：4 张卡片展示总线索/新线索/已转化/分配人员数（Bento Grid 3.4）。
 * 从 lead-engine/index.tsx 抽离以减少主文件长度。
 */
const LeadStatsCards: React.FC<LeadStatsCardsProps> = ({ stats }) => {
  // M-03: byStatus/byAssignee 缺失或非数组时降级空数组（.find/.length 前置守卫）
  const byStatus = safeArray<LeadStatistics['byStatus'][number]>(stats?.byStatus);
  const byAssignee = safeArray<LeadStatistics['byAssignee'][number]>(stats?.byAssignee);
  return (
    <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
      <Col xs={12} sm={6}>
        <Card size="small">
          <Statistic title="总线索数" value={stats?.total ?? 0} prefix={<RadarChartOutlined />} />
        </Card>
      </Col>
      <Col xs={12} sm={6}>
        <Card size="small">
          <Statistic title="新线索" value={byStatus.find((s) => s.status === 'new')?.count ?? 0} />
        </Card>
      </Col>
      <Col xs={12} sm={6}>
        <Card size="small">
          <Statistic
            title="已转化"
            value={byStatus.find((s) => s.status === 'converted')?.count ?? 0}
            valueStyle={{ color: '#3D7A6E' }}
          />
        </Card>
      </Col>
      <Col xs={12} sm={6}>
        <Card size="small">
          <Statistic title="分配人员数" value={byAssignee.length} prefix={<UserSwitchOutlined />} />
        </Card>
      </Col>
    </Row>
  );
};

export default LeadStatsCards;
