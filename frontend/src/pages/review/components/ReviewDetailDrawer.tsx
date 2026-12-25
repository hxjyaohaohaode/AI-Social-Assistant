import React from 'react';
import { Drawer, Descriptions, Tag, Timeline, Typography, Empty, Progress, Divider } from 'antd';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
  RobotOutlined,
} from '@ant-design/icons';
import type { ReviewTask, ReviewStage } from '@/types/closed-loop';

const { Text, Paragraph } = Typography;

interface ReviewDetailDrawerProps {
  open: boolean;
  task: ReviewTask | null;
  onClose: () => void;
}

const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  bilibili: 'B站',
};

const stageLabels: Record<ReviewStage, string> = {
  first: '初审',
  second: '复审',
  final: '终审',
};

const statusLabels: Record<string, { text: string; color: string }> = {
  pending: { text: '待审核', color: 'default' },
  ai_reviewing: { text: 'AI 审核中', color: 'processing' },
  ai_passed: { text: 'AI 通过', color: 'blue' },
  ai_rejected: { text: 'AI 驳回', color: 'orange' },
  approved: { text: '已通过', color: 'green' },
  rejected: { text: '已驳回', color: 'red' },
};

/**
 * Task 16.3: 审核详情 Drawer
 *
 * 设计意图：
 *   展示审核任务的完整信息，包括：
 *   - 基本信息：内容/平台/状态/当前阶段
 *   - AI 评分：4 维度评分 + 总分 + AI 意见
 *   - 审核历史：Timeline 展示各阶段流转记录
 *   - 驳回信息：若被驳回，展示驳回原因与说明
 *
 * 设计规范合规：
 *   - 渐进式浏览：信息分区块展示，从概览到细节
 *   - 无 emoji：使用 Ant Design 图标
 *   - 情感化设计：审核历史用 Timeline 可视化，让流程一目了然
 */
const ReviewDetailDrawer: React.FC<ReviewDetailDrawerProps> = ({ open, task, onClose }) => {
  if (!task) {
    return (
      <Drawer open={open} onClose={onClose} width={520}>
        <Empty description="未选择审核任务" />
      </Drawer>
    );
  }

  const statusCfg = statusLabels[task.status] || statusLabels.pending;

  /**
   * 渲染 AI 评分维度
   */
  const renderAiScores = () => {
    if (!task.aiScores) return <Text type="secondary">AI 未审核</Text>;
    const dimensions: Array<{ key: keyof typeof task.aiScores; label: string }> = [
      { key: 'platformCompliance', label: '平台合规' },
      { key: 'brandConsistency', label: '品牌一致性' },
      { key: 'contentQuality', label: '内容质量' },
      { key: 'differentiation', label: '差异化' },
    ];
    return (
      <div>
        {dimensions.map((dim) => {
          const score = task.aiScores?.[dim.key] ?? 0;
          const color = score >= 80 ? '#3D7A6E' : score >= 60 ? '#e8a838' : '#C73E3E';
          return (
            <div key={dim.key} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                <Text style={{ fontSize: 12 }}>{dim.label}</Text>
                <Text strong style={{ fontSize: 12, color }}>{score}</Text>
              </div>
              <Progress
                percent={score}
                size="small"
                strokeColor={color}
                showInfo={false}
              />
            </div>
          );
        })}
        {task.aiTotalScore !== null && task.aiTotalScore !== undefined && (
          <div style={{ marginTop: 8, textAlign: 'right' }}>
            <Text strong>总分：{task.aiTotalScore.toFixed(1)}</Text>
          </div>
        )}
      </div>
    );
  };

  /**
   * 渲染审核历史 Timeline
   */
  const renderTimeline = () => {
    const history = task.stageHistory ?? [];
    if (history.length === 0) {
      return <Text type="secondary">暂无审核历史</Text>;
    }

    return (
      <Timeline
        items={history.map((item, idx) => {
          const isApproved = item.action === 'approved';
          const color = isApproved ? 'green' : 'red';
          const icon = isApproved ? <CheckCircleOutlined /> : <CloseCircleOutlined />;
          return {
            color,
            dot: icon,
            children: (
              <div key={idx}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <Tag color={isApproved ? 'green' : 'red'}>
                    {stageLabels[item.stage] || item.stage}
                  </Tag>
                  <Text strong style={{ fontSize: 13 }}>
                    {isApproved ? '通过' : '驳回'}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    {new Date(item.reviewedAt || item.timestamp || '').toLocaleString('zh-CN')}
                  </Text>
                </div>
                {item.comment && (
                  <Paragraph style={{ fontSize: 12, margin: '4px 0', color: 'var(--text-color, #1A1A1E)' }}>
                    {item.comment}
                  </Paragraph>
                )}
                {item.rejectReason && (
                  <Text type="danger" style={{ fontSize: 12 }}>
                    驳回原因：{item.rejectReason}
                  </Text>
                )}
              </div>
            ),
          };
        })}
      />
    );
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={560}
      title={
        <div>
          <Text strong>{task.contentTitle || '审核详情'}</Text>
          <div style={{ marginTop: 4 }}>
            <Tag color={statusCfg.color}>{statusCfg.text}</Tag>
            {task.stage && <Tag color="blue">{stageLabels[task.stage]}阶段</Tag>}
          </div>
        </div>
      }
    >
      {/* 基本信息 */}
      <Descriptions title="基本信息" column={1} size="small" bordered>
        <Descriptions.Item label="内容标题">
          {task.contentTitle || `内容 ${task.contentId.slice(0, 8)}`}
        </Descriptions.Item>
        <Descriptions.Item label="平台">
          <Tag>{platformLabels[task.platform] || task.platform}</Tag>
        </Descriptions.Item>
        <Descriptions.Item label="审核类型">
          {task.reviewType === 'pre_publish' ? '发布前审核' : task.reviewType === 'post_publish' ? '发布后审核' : '申诉审核'}
        </Descriptions.Item>
        <Descriptions.Item label="提交时间">
          {new Date(task.createdAt).toLocaleString('zh-CN')}
        </Descriptions.Item>
      </Descriptions>

      <Divider />

      {/* AI 评分 */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
          <RobotOutlined style={{ color: 'var(--accent-purple, #8b5cf6)' }} />
          <Text strong>AI 智能评分</Text>
        </div>
        {renderAiScores()}
        {task.aiComment && (
          <div style={{ marginTop: 12, padding: 10, background: 'var(--bg-elevated, rgba(0,0,0,0.02))', borderRadius: 6 }}>
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>
              AI 审核意见
            </Text>
            <Paragraph style={{ margin: 0, fontSize: 13 }}>
              {task.aiComment}
            </Paragraph>
          </div>
        )}
      </div>

      <Divider />

      {/* 审核历史 */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
          <ClockCircleOutlined style={{ color: 'var(--accent-blue, #4A6FA5)' }} />
          <Text strong>审核流转历史</Text>
        </div>
        {renderTimeline()}
      </div>

      {/* 驳回信息 */}
      {task.status === 'rejected' && task.rejectReason && (
        <>
          <Divider />
          <div style={{ padding: 12, background: 'rgba(199, 62, 62, 0.04)', borderRadius: 6, border: '1px solid rgba(199, 62, 62, 0.15)' }}>
            <Text type="danger" strong style={{ display: 'block', marginBottom: 6 }}>
              <CloseCircleOutlined /> 驳回原因
            </Text>
            <Paragraph style={{ margin: 0, fontSize: 13 }}>
              {task.rejectReason}
            </Paragraph>
            {task.reviewerComment && (
              <div style={{ marginTop: 8 }}>
                <Text type="secondary" style={{ fontSize: 11 }}>审核人说明：</Text>
                <Paragraph style={{ margin: '4px 0 0', fontSize: 12 }}>
                  {task.reviewerComment}
                </Paragraph>
              </div>
            )}
          </div>
        </>
      )}
    </Drawer>
  );
};

export default ReviewDetailDrawer;
