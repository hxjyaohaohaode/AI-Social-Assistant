import React, { useEffect, useState, useCallback } from 'react';
import { App, Card, Descriptions, Tag, Space, Button, Spin, Result, Row, Col, Statistic, Progress, Typography } from 'antd';
import {
  ArrowLeftOutlined, ThunderboltOutlined, UserSwitchOutlined, ReloadOutlined,
} from '@ant-design/icons';
import { useParams, useNavigate } from 'react-router-dom';
import { getLeadDetail, scoreMultiDim, autoAssignLead, updateLeadStatus } from '@/services/leads';
import type { LeadDetail, LeadPlatform, LeadStatus, LeadSourceType, LeadMultiDimScore } from '@/types/leads';
import TypeWriter from '@/components/TypeWriter';
import { parseDetailLike, safeDateText } from '@/utils/schema-guard';

const { Text } = Typography;

const platformLabels: Record<LeadPlatform, string> = {
  douyin: '抖音', xiaohongshu: '小红书', wechat_channel: '视频号', other: '其他',
};
const statusLabels: Record<LeadStatus, string> = {
  new: '新线索', contacted: '已联系', qualified: '已确认', converted: '已转化', lost: '已流失',
};
const statusColors: Record<LeadStatus, string> = {
  new: 'blue', contacted: 'processing', qualified: 'orange', converted: 'green', lost: 'default',
};
const sourceTypeLabels: Partial<Record<LeadSourceType, string>> = {
  comment: '评论', direct_message: '私信', follow: '关注', form: '表单', profile: '主页',
};

/**
 * Task 19：线索详情页。
 *
 * 展示单条线索完整信息 + AI 多维评分结果 + 自动分配操作。
 * 设计规范：纸张质感（卡片承载阅读内容）、渐进式浏览（基础信息→评分→操作）。
 */
const LeadDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { message } = App.useApp();

  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [scoring, setScoring] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [scoreResult, setScoreResult] = useState<LeadMultiDimScore | null>(null);
  const [statusUpdating, setStatusUpdating] = useState(false);

  const fetchDetail = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const result = await getLeadDetail(id);
      // M-03: 详情 schema 守卫（确认存在性，原样保留业务字段），异常进 404 稳定分支
      setLead(parseDetailLike<LeadDetail>(result.data, 'lead-engine/leads/:id'));
    } catch {
      message.error('获取线索详情失败');
    } finally {
      setLoading(false);
    }
  }, [id, message]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  /** Task 19.2：AI 多维评分 */
  const handleScore = async () => {
    if (!id) return;
    setScoring(true);
    try {
      const result = await scoreMultiDim(id);
      setScoreResult(result.data ?? null);
      message.success('AI 多维评分完成');
      fetchDetail();
    } catch {
      message.error('AI 评分失败');
    } finally {
      setScoring(false);
    }
  };

  /** Task 19.3：自动分配 */
  const handleAssign = async () => {
    if (!id) return;
    setAssigning(true);
    try {
      const result = await autoAssignLead(id);
      const data = result.data;
      if (data) {
        message.success(`已分配给 ${data.assignedTo}：${data.reason}`);
      }
      fetchDetail();
    } catch {
      message.error('自动分配失败');
    } finally {
      setAssigning(false);
    }
  };

  /** 更新线索状态 */
  const handleStatusChange = async (newStatus: LeadStatus) => {
    if (!id) return;
    setStatusUpdating(true);
    try {
      await updateLeadStatus(id, newStatus);
      message.success(`状态已更新为：${statusLabels[newStatus]}`);
      fetchDetail();
    } catch {
      message.error('状态更新失败');
    } finally {
      setStatusUpdating(false);
    }
  };

  if (loading) {
    return (
      <div className="page-container" style={{ textAlign: 'center', padding: 60 }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!lead) {
    return (
      <div className="page-container">
        <Result status="404" title="线索不存在" subTitle={`未找到 ID 为 ${id} 的线索`} extra={<Button type="primary" onClick={() => navigate('/customer/lead-engine')}>返回列表</Button>} />
      </div>
    );
  }

  return (
    <div className="page-container">
      <Card title={
        <Space>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/customer/lead-engine')} />
          <TypeWriter text="线索详情" speed={50} />
        </Space>
      } extra={
        <Space>
          <Button icon={<ThunderboltOutlined />} loading={scoring} onClick={handleScore}>AI 评分</Button>
          <Button icon={<UserSwitchOutlined />} loading={assigning} onClick={handleAssign}>自动分配</Button>
          <Button icon={<ReloadOutlined />} onClick={fetchDetail}>刷新</Button>
        </Space>
      }>
        <Row gutter={[16, 16]}>
          {/* 基础信息 */}
          <Col xs={24} lg={14}>
            <Card size="small" title="基础信息" style={{ marginBottom: 16 }}>
              <Descriptions column={2} size="small">
                <Descriptions.Item label="平台">
                  <Tag color="blue">{platformLabels[lead.platform] || lead.platform}</Tag>
                </Descriptions.Item>
                <Descriptions.Item label="来源">
                  <Tag>{lead.sourceType ? sourceTypeLabels[lead.sourceType] || lead.sourceType : lead.source}</Tag>
                </Descriptions.Item>
                <Descriptions.Item label="状态">
                  <Tag color={statusColors[lead.status]}>{statusLabels[lead.status]}</Tag>
                </Descriptions.Item>
                <Descriptions.Item label="评分">
                  <Tag color={lead.score >= 70 ? 'green' : lead.score >= 40 ? 'orange' : 'red'}>{lead.score}</Tag>
                </Descriptions.Item>
                <Descriptions.Item label="分配给">{lead.assignedTo || '未分配'}</Descriptions.Item>
                <Descriptions.Item label="创建时间">{safeDateText(lead.createdAt)}</Descriptions.Item>
                <Descriptions.Item label="联系方式" span={2}>{lead.contactInfo || '无'}</Descriptions.Item>
              </Descriptions>
            </Card>

            <Card size="small" title="线索内容">
              <Text style={{ whiteSpace: 'pre-wrap', display: 'block', lineHeight: 1.8 }}>{lead.content}</Text>
            </Card>
          </Col>

          {/* 评分结果 + 状态操作 */}
          <Col xs={24} lg={10}>
            <Card size="small" title="AI 多维评分" style={{ marginBottom: 16 }}>
              {scoreResult ? (
                <Space direction="vertical" style={{ width: '100%' }} size="middle">
                  <Row gutter={16}>
                    <Col span={8}>
                      <Statistic title="意向度" value={scoreResult.intentScore} suffix="/100" />
                      <Progress percent={scoreResult.intentScore} showInfo={false} strokeColor="#4A6FA5" size="small" />
                    </Col>
                    <Col span={8}>
                      <Statistic title="匹配度" value={scoreResult.matchScore} suffix="/100" />
                      <Progress percent={scoreResult.matchScore} showInfo={false} strokeColor="#3D7A6E" size="small" />
                    </Col>
                    <Col span={8}>
                      <Statistic title="转化概率" value={scoreResult.conversionProbability} suffix="/100" />
                      <Progress percent={scoreResult.conversionProbability} showInfo={false} strokeColor="#8B6210" size="small" />
                    </Col>
                  </Row>
                  <div>
                    <Text type="secondary" style={{ fontSize: 12 }}>评分理由：</Text>
                    <Text style={{ display: 'block', marginTop: 4, lineHeight: 1.6 }}>{scoreResult.reasoning}</Text>
                  </div>
                </Space>
              ) : (
                <Text type="secondary">点击&quot;AI 评分&quot;按钮生成分维度评分结果</Text>
              )}
            </Card>

            <Card size="small" title="状态流转">
              <Space wrap>
                {(['new', 'contacted', 'qualified', 'converted', 'lost'] as LeadStatus[]).map((s) => (
                  <Button
                    key={s} size="small" loading={statusUpdating}
                    disabled={lead.status === s}
                    onClick={() => handleStatusChange(s)}
                  >
                    {statusLabels[s]}
                  </Button>
                ))}
              </Space>
            </Card>
          </Col>
        </Row>
      </Card>
    </div>
  );
};

export default LeadDetailPage;
