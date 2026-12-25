import React from 'react';
import { Row, Col, Card, Statistic, Tag, Space, Alert } from 'antd';
import {
  BarChartOutlined, EyeOutlined, HeartOutlined, RiseOutlined,
  AlertOutlined, SoundOutlined, ReadOutlined, MessageOutlined,
} from '@ant-design/icons';
import type { FeedbackReport } from './types';

interface OverviewPanelProps {
  report: FeedbackReport | null;
}

/**
 * 数据概览面板：展示回收内容统计、平台分布、异常告警。
 *
 * 从 closed-loop.tsx 提取，遵循设计规范第三章非对称构图——
 * 四个统计卡片采用 6:6:6:6 网格但在小屏自适应为 12:12:12:12。
 */
const OverviewPanel: React.FC<OverviewPanelProps> = ({ report }) => {
  const platformIcon = (platform: string) => {
    if (platform === 'douyin') return <SoundOutlined style={{ marginRight: 4 }} />;
    if (platform === 'xiaohongshu') return <ReadOutlined style={{ marginRight: 4 }} />;
    return <MessageOutlined style={{ marginRight: 4 }} />;
  };

  const platformName = (platform: string) => {
    const names: Record<string, string> = { douyin: '抖音', xiaohongshu: '小红书', wechat_channel: '视频号' };
    return names[platform] || platform;
  };

  return (
    <div>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title={<span><BarChartOutlined style={{ marginRight: 4 }} />回收内容数</span>} value={report?.totalItems || 0} suffix="条" />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title={<span><EyeOutlined style={{ marginRight: 4 }} />总播放量</span>} value={report?.totalViews || 0} />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title={<span><HeartOutlined style={{ marginRight: 4 }} />总互动</span>}
              value={(report?.totalLikes || 0) + (report?.totalComments || 0) + (report?.totalShares || 0)}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic
              title={<span><RiseOutlined style={{ marginRight: 4 }} />平均互动率</span>}
              value={((report?.avgEngagementRate || 0) * 100).toFixed(2)}
              suffix="%"
            />
          </Card>
        </Col>
      </Row>

      {/* 平台分布 */}
      {report?.platforms && Object.keys(report.platforms).length > 0 && (
        <Card size="small" title="平台数据分布" style={{ marginBottom: 16 }}>
          <Space wrap>
            {Object.entries(report.platforms).map(([platform, count]) => (
              <Tag key={platform} color="blue">
                <span>{platformIcon(platform)}{platformName(platform)}</span>
                : {count}条
              </Tag>
            ))}
          </Space>
        </Card>
      )}

      {/* 异常告警 */}
      {report?.anomalies && report.anomalies.length > 0 && (
        <Card
          size="small"
          title={<span><AlertOutlined style={{ color: '#C73E3E' }} /> 异常告警</span>}
          style={{ marginBottom: 16, borderColor: 'rgba(232, 93, 93, 0.2)' }}
        >
          {report.anomalies.map((a, i) => (
            <Alert
              key={i}
              type={a.severity === 'high' ? 'error' : 'warning'}
              message={a.issue}
              showIcon
              style={{ marginBottom: 8 }}
            />
          ))}
        </Card>
      )}
    </div>
  );
};

export default OverviewPanel;
