import React, { useEffect, useState } from 'react';
import { App, Card, Row, Col, Avatar, Tag, Progress, Empty, Button, Space, Typography } from 'antd';
import { UserOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { getLeads, batchScoreLeads } from '@/services/leads';
import type { Lead, LeadPlatform, LeadStatus } from '@/types/leads';
import SkeletonList from '@/components/SkeletonList';
import TypeWriter from '@/components/TypeWriter';

const { Text } = Typography;

const platformLabels: Record<LeadPlatform, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  other: '其他',
};

const platformColors: Record<LeadPlatform, string> = {
  douyin: 'var(--accent-douyin)',
  xiaohongshu: 'var(--accent-xiaohongshu)',
  wechat_channel: 'var(--accent-wechat)',
  other: 'default',
};

const statusLabels: Record<LeadStatus, string> = {
  new: '新线索',
  contacted: '已联系',
  qualified: '已确认',
  converted: '已转化',
  lost: '已流失',
};

const statusColors: Record<LeadStatus, string> = {
  new: 'blue',
  contacted: 'processing',
  qualified: 'orange',
  converted: 'green',
  lost: 'default',
};

interface LeadGroup {
  title: string;
  color: string;
  filter: (lead: Lead) => boolean;
}

const groups: LeadGroup[] = [
  { title: '高意向 (>70)', color: 'var(--success-color)', filter: (l) => l.score > 70 },
  { title: '中意向 (40-70)', color: 'var(--warning-color)', filter: (l) => l.score >= 40 && l.score <= 70 },
  { title: '低意向 (<40)', color: 'var(--error-color)', filter: (l) => l.score < 40 },
];

const getScoreColor = (score: number): string => {
  if (score > 70) return 'var(--success-color)';
  if (score >= 40) return 'var(--warning-color)';
  return 'var(--error-color)';
};

const LeadCard: React.FC<{ lead: Lead }> = ({ lead }) => (
  <Card size="small" hoverable style={{ marginBottom: 8 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <Avatar size="small" icon={<UserOutlined />} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 500, fontSize: 13, color: 'var(--text-color)' }}>{lead.source}</span>
          <Tag color={platformColors[lead.platform]} style={{ fontSize: 11 }}>{platformLabels[lead.platform]}</Tag>
        </div>
        <div style={{ marginTop: 4 }}>
          <Progress
            percent={lead.score}
            size="small"
            strokeColor={getScoreColor(lead.score)}
            format={(val) => `${val}分`}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
          <Tag color={statusColors[lead.status]} style={{ fontSize: 11 }}>{statusLabels[lead.status]}</Tag>
          <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{lead.createdAt}</span>
        </div>
      </div>
    </div>
  </Card>
);

const LeadsScoringPage: React.FC = () => {
  const { message } = App.useApp();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [batchScoring, setBatchScoring] = useState(false);

  useEffect(() => {
    const fetchLeads = async () => {
      try {
        const result = await getLeads({ pageSize: 100 });
        setLeads(result.data?.items ?? []);
      } catch {
        message.error('获取线索数据失败');
      } finally {
        setLoading(false);
      }
    };
    fetchLeads();
  }, []);

  /**
   * 批量 AI 评分
   * 调用后端 POST /leads/score/batch，对所有未评分或需刷新的线索执行 BANT 多维度评分
   * 完成后重新拉取列表，让用户看到最新分组结果
   */
  const handleBatchScore = async () => {
    setBatchScoring(true);
    try {
      const result = await batchScoreLeads({ limit: 100 });
      const data = result.data;
      message.success(`批量评分完成：共处理 ${data?.scored ?? 0} 条线索`);
      const refresh = await getLeads({ pageSize: 100 });
      setLeads(refresh.data?.items ?? []);
    } catch {
      message.error('批量评分失败');
    } finally {
      setBatchScoring(false);
    }
  };

  if (loading) {
    return (
      <div className="page-container">
        <Row gutter={16}>
          <Col xs={24} md={8}><SkeletonList rows={4} avatar /></Col>
          <Col xs={24} md={8}><SkeletonList rows={4} avatar /></Col>
          <Col xs={24} md={8}><SkeletonList rows={4} avatar /></Col>
        </Row>
      </div>
    );
  }

  return (
    <div className="page-container">
      <Card style={{ marginBottom: 16, borderTop: '3px solid var(--accent-color, #4a6fa5)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <Text strong style={{ fontSize: 16 }}>
              <TypeWriter text="AI 智能线索评分" speed={50} />
            </Text>
            <br />
            <Text type="secondary" style={{ fontSize: 12 }}>
              基于 BANT 模型（意图/需求/预算/权限/时机）对线索进行多维度 AI 评分
            </Text>
          </div>
          <Space>
            <Button
              type="primary"
              icon={<ThunderboltOutlined />}
              loading={batchScoring}
              onClick={handleBatchScore}
            >
              批量 AI 评分
            </Button>
          </Space>
        </div>
      </Card>
      <Row gutter={[16, 16]}>
        {groups.map((group) => {
          const groupLeads = leads.filter(group.filter);
          return (
            <Col xs={24} md={8} key={group.title}>
              <Card
                title={
                  <span style={{ color: group.color }}>
                    <TypeWriter text={group.title} speed={50} /> ({groupLeads.length})
                  </span>
                }
                style={{ borderTop: `3px solid ${group.color}` }}
              >
                {groupLeads.length === 0 ? (
                  <Empty description="暂无线索" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                ) : (
                  groupLeads.map((lead) => <LeadCard key={lead.id} lead={lead} />)
                )}
              </Card>
            </Col>
          );
        })}
      </Row>
    </div>
  );
};

export default LeadsScoringPage;
