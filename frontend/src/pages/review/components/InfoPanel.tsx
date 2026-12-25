import React from 'react';
import { Descriptions, Tag, Typography, Empty, Divider, Space, Progress } from 'antd';
import Icon from '@/components/Icon';
import type { ReviewTask } from '@/types/closed-loop';

const { Text, Paragraph } = Typography;

interface InfoPanelProps {
  /** 当前审核任务 */
  task: ReviewTask | null;
}

/** 平台中文映射 */
const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  bilibili: 'B站',
};

/**
 * 审核中心 — 右侧信息面板
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 占据右侧 40% 宽度，承载内容的元信息（标题/正文/标签/平台适配/关联选题/AI参数）
 *   2. 纸张质感（规范 4.7）：柔和阴影 + 暖灰背景，传达"阅读仪式感"
 *   3. 渐进式浏览：信息按认知优先级分层展示（钩子→展开→深化）
 *   4. 非对称构图：标题区横跨全宽，下方信息分组错落排列
 *
 * 字段说明：
 *   ReviewTask 类型当前未携带 body/tags/platformVersions/topicId/aiParams 等字段，
 *   这里通过本地扩展接口兼容未来后端扩展，缺失字段优雅降级显示空状态。
 *   [待后端实测验证] 后端 review.controller.ts 可能扩展 ReviewTask DTO
 */
const InfoPanel: React.FC<InfoPanelProps> = ({ task }) => {
  if (!task) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(250, 249, 247, 0.75)',
          backdropFilter: 'blur(12px)',
          borderRadius: 14,
        }}
      >
        <Empty description="选择待审内容后展示详情" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      </div>
    );
  }

  // 本地扩展类型：兼容后端可能返回的扩展字段
  const t = task as ReviewTask & {
    body?: string;
    tags?: string[];
    platformVersions?: Array<{ platform: string; version: string; adaptedAt: string }>;
    topicId?: string;
    topicTitle?: string;
    aiParams?: Record<string, unknown>;
  };

  /** 渲染 AI 评分（4 维度） */
  const renderAiScores = () => {
    if (!task.aiScores) return null;
    const dims: Array<{ key: keyof typeof task.aiScores; label: string }> = [
      { key: 'platformCompliance', label: '平台合规' },
      { key: 'brandConsistency', label: '品牌一致' },
      { key: 'contentQuality', label: '内容质量' },
      { key: 'differentiation', label: '差异化' },
    ];
    return (
      <Space direction="vertical" size={4} style={{ width: '100%' }}>
        {dims.map((dim) => {
          const score = task.aiScores?.[dim.key] ?? 0;
          const color = score >= 80 ? '#3D7A6E' : score >= 60 ? '#D4A574' : '#C73E3E';
          return (
            <div key={dim.key}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                <Text style={{ fontSize: 11 }}>{dim.label}</Text>
                <Text strong style={{ fontSize: 11, color }}>
                  {score}
                </Text>
              </div>
              <Progress percent={score} size="small" strokeColor={color} showInfo={false} />
            </div>
          );
        })}
      </Space>
    );
  };

  return (
    <div
      style={{
        height: '100%',
        overflowY: 'auto',
        padding: 20,
        background: 'rgba(250, 249, 247, 0.85)',
        backdropFilter: 'blur(12px)',
        borderRadius: 14,
        border: '1px solid rgba(209, 208, 204, 0.25)',
        boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
      }}
    >
      {/* 标题区（横跨全宽） */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Tag color="blue" style={{ margin: 0 }}>
            {platformLabels[task.platform] || task.platform}
          </Tag>
          {task.stage && (
            <Tag style={{ margin: 0, background: 'rgba(212, 165, 116, 0.12)', border: 'none', color: '#8B6210' }}>
              {task.stage === 'first' ? '初审' : task.stage === 'second' ? '复审' : '终审'}
            </Tag>
          )}
        </div>
        <Text strong style={{ fontSize: 17, lineHeight: 1.4, display: 'block' }}>
          {task.contentTitle || `内容 ${task.contentId.slice(0, 8)}`}
        </Text>
      </div>

      <Divider style={{ margin: '12px 0' }} />

      {/* 正文 */}
      {t.body && (
        <div style={{ marginBottom: 16 }}>
          <SectionHeader icon="FileText" title="正文" />
          <Paragraph
            style={{
              fontSize: 13,
              lineHeight: 1.7,
              color: 'var(--text-color)',
              margin: '8px 0 0',
              maxHeight: 180,
              overflow: 'auto',
            }}
          >
            {t.body}
          </Paragraph>
        </div>
      )}

      {/* 标签 */}
      {t.tags && t.tags.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <SectionHeader icon="Tag" title="标签" />
          <Space size={4} wrap style={{ marginTop: 8 }}>
            {t.tags.map((tag, idx) => (
              <Tag
                key={`${tag}-${idx}`}
                style={{
                  background: 'rgba(74, 111, 165, 0.08)',
                  border: 'none',
                  color: '#4A6FA5',
                  borderRadius: 4,
                  fontSize: 11,
                }}
              >
                {tag}
              </Tag>
            ))}
          </Space>
        </div>
      )}

      {/* 平台适配版本 */}
      {t.platformVersions && t.platformVersions.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <SectionHeader icon="Layers" title="平台适配版本" />
          <Space direction="vertical" size={6} style={{ width: '100%', marginTop: 8 }}>
            {t.platformVersions.map((pv, idx) => (
              <div
                key={`${pv.platform}-${idx}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  background: 'rgba(255, 255, 255, 0.5)',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                <Text style={{ fontSize: 12 }}>
                  {platformLabels[pv.platform] || pv.platform} · v{pv.version}
                </Text>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  {new Date(pv.adaptedAt).toLocaleString('zh-CN')}
                </Text>
              </div>
            ))}
          </Space>
        </div>
      )}

      {/* 关联选题 */}
      {t.topicTitle && (
        <div style={{ marginBottom: 16 }}>
          <SectionHeader icon="Lightbulb" title="关联选题" />
          <div
            style={{
              marginTop: 8,
              padding: '8px 12px',
              background: 'rgba(212, 165, 116, 0.08)',
              borderRadius: 6,
              border: '1px solid rgba(212, 165, 116, 0.2)',
            }}
          >
            <Text style={{ fontSize: 12 }}>{t.topicTitle}</Text>
          </div>
        </div>
      )}

      {/* AI 评分 */}
      {task.aiScores && (
        <div style={{ marginBottom: 16 }}>
          <SectionHeader icon="Sparkles" title="AI 评分" />
          <div style={{ marginTop: 8 }}>{renderAiScores()}</div>
          {task.aiTotalScore !== null && task.aiTotalScore !== undefined && (
            <div style={{ textAlign: 'right', marginTop: 6 }}>
              <Text strong style={{ fontSize: 13 }}>
                总分 {task.aiTotalScore.toFixed(1)}
              </Text>
            </div>
          )}
          {task.aiComment && (
            <Paragraph style={{ marginTop: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
              {task.aiComment}
            </Paragraph>
          )}
        </div>
      )}

      {/* AI 生成参数（深化层） */}
      {t.aiParams && (
        <div style={{ marginBottom: 16 }}>
          <SectionHeader icon="Cpu" title="AI 生成参数" />
          <Descriptions column={1} size="small" style={{ marginTop: 8 }}>
            {Object.entries(t.aiParams).map(([key, value]) => (
              <Descriptions.Item key={key} label={key}>
                <Text style={{ fontSize: 12 }}>{String(value)}</Text>
              </Descriptions.Item>
            ))}
          </Descriptions>
        </div>
      )}

      {/* 基础元信息 */}
      <Divider style={{ margin: '12px 0' }} />
      <Descriptions column={1} size="small">
        <Descriptions.Item label="内容ID">
          <Text type="secondary" style={{ fontSize: 11 }}>
            {task.contentId}
          </Text>
        </Descriptions.Item>
        <Descriptions.Item label="提交时间">
          <Text type="secondary" style={{ fontSize: 11 }}>
            {new Date(task.createdAt).toLocaleString('zh-CN')}
          </Text>
        </Descriptions.Item>
      </Descriptions>
    </div>
  );
};

/** 小节标题组件（统一图标 + 文字样式） */
const SectionHeader: React.FC<{ icon: React.ComponentProps<typeof Icon>['name']; title: string }> = ({
  icon,
  title,
}) => (
  <Space size={6}>
    <Icon name={icon} size={14} color="#4A6FA5" />
    <Text strong style={{ fontSize: 12, color: 'var(--text-color)' }}>
      {title}
    </Text>
  </Space>
);

export default InfoPanel;
