/**
 * 内容详情页 — 8 个 Tab Panel 实现。
 *
 * 从 DetailTabs.tsx 抽离以减少主文件长度。
 * 每个 Panel 仅做最小展示，复杂交互（版本 diff）由父组件 Modal 处理。
 */
import React from 'react';
import { Descriptions, Tag, Empty, Timeline, List, Image, Space, Button, Statistic, Row, Col } from 'antd';
import { PictureOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { ContentAggregatedDetail } from '@/services/content';
import type { ContentVersion } from '@/types/content';
import {
  statusLabels, typeLabels, platformLabels,
  PUBLISH_STATUS_LABELS, REVIEW_LEVEL_LABELS, REVIEW_RESULT_LABELS,
} from './constants';

// ============ Panel 实现 ============

export const InfoPanel: React.FC<{ detail: ContentAggregatedDetail }> = ({ detail }) => {
    const c = detail.content;
    return (
        <Descriptions bordered column={2} size="small">
            <Descriptions.Item label="标题">{c.title}</Descriptions.Item>
            <Descriptions.Item label="类型"><Tag>{typeLabels[c.contentType] || c.contentType}</Tag></Descriptions.Item>
            <Descriptions.Item label="状态"><Tag>{statusLabels[c.status] || c.status}</Tag></Descriptions.Item>
            <Descriptions.Item label="版本">{c.version ? `v${c.version}` : '-'}</Descriptions.Item>
            <Descriptions.Item label="平台">{c.platform ? <Tag>{platformLabels[c.platform] || c.platform}</Tag> : '-'}</Descriptions.Item>
            <Descriptions.Item label="创建时间">{dayjs(c.createdAt).format('YYYY-MM-DD HH:mm')}</Descriptions.Item>
            <Descriptions.Item label="更新时间">{dayjs(c.updatedAt).format('YYYY-MM-DD HH:mm')}</Descriptions.Item>
            <Descriptions.Item label="发布时间">{c.publishedAt ? dayjs(c.publishedAt).format('YYYY-MM-DD HH:mm') : '-'}</Descriptions.Item>
            <Descriptions.Item label="标签" span={2}>
                {c.hashtags && c.hashtags.length > 0
                    ? c.hashtags.map((t) => <Tag key={t}>{t}</Tag>)
                    : <span style={{ color: 'var(--text-tertiary)' }}>-</span>}
            </Descriptions.Item>
            <Descriptions.Item label="正文" span={2}>
                <div style={{ maxHeight: 360, overflow: 'auto', padding: '8px 0', whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>
                    {c.body || <span style={{ color: 'var(--text-tertiary)' }}>（无正文）</span>}
                </div>
            </Descriptions.Item>
        </Descriptions>
    );
};

export const PublishRecordsPanel: React.FC<{ detail: ContentAggregatedDetail }> = ({ detail }) => {
    if (detail.publishRecords.length === 0) return <Empty description="暂无发布记录" />;
    return (
        <List
            itemLayout="vertical"
            dataSource={detail.publishRecords}
            renderItem={(r) => {
                const statusInfo = PUBLISH_STATUS_LABELS[r.status] || { label: r.status, color: 'default' };
                return (
                    <List.Item key={r.id}>
                        <Space size={8} wrap>
                            <Tag color={statusInfo.color}>{statusInfo.label}</Tag>
                            <Tag>{platformLabels[r.platform] || r.platform}</Tag>
                            {r.accountDisplayName && <Tag>{r.accountDisplayName}</Tag>}
                            {r.publishedAt && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                                发布于 {dayjs(r.publishedAt).format('YYYY-MM-DD HH:mm')}
                            </span>}
                            {r.scheduledAt && <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                                排期 {dayjs(r.scheduledAt).format('YYYY-MM-DD HH:mm')}
                            </span>}
                        </Space>
                        {r.platformUrl && (
                            <div style={{ marginTop: 6 }}>
                                <a href={r.platformUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12 }}>
                                    查看平台原文 →
                                </a>
                            </div>
                        )}
                        {r.errorMessage && (
                            <div style={{ marginTop: 6, color: '#C73E3E', fontSize: 12 }}>失败原因：{r.errorMessage}</div>
                        )}
                    </List.Item>
                );
            }}
        />
    );
};

export const StatsPanel: React.FC<{ detail: ContentAggregatedDetail }> = ({ detail }) => {
    if (detail.stats.length === 0) return <Empty description="暂无数据回流" />;
    const total = detail.stats.reduce((acc, s) => ({
        views: acc.views + (s.views || 0),
        likes: acc.likes + (s.likes || 0),
        comments: acc.comments + (s.comments || 0),
        shares: acc.shares + (s.shares || 0),
        saves: acc.saves + (s.saves || 0),
    }), { views: 0, likes: 0, comments: 0, shares: 0, saves: 0 });
    return (
        <div>
            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                <Col xs={12} sm={8}><Statistic title="总浏览" value={total.views} /></Col>
                <Col xs={12} sm={8}><Statistic title="总点赞" value={total.likes} valueStyle={{ color: '#3D7A6E' }} /></Col>
                <Col xs={12} sm={8}><Statistic title="总评论" value={total.comments} /></Col>
                <Col xs={12} sm={8}><Statistic title="总分享" value={total.shares} /></Col>
                <Col xs={12} sm={8}><Statistic title="总收藏" value={total.saves} /></Col>
            </Row>
            <List
                size="small"
                dataSource={detail.stats}
                renderItem={(s, idx) => (
                    <List.Item>
                        <Space size={12} wrap>
                            <span>#{idx + 1}</span>
                            <span>浏览 {s.views}</span>
                            <span>点赞 {s.likes}</span>
                            <span>评论 {s.comments}</span>
                            <span>分享 {s.shares}</span>
                            {s.saves !== undefined && <span>收藏 {s.saves}</span>}
                            {s.engagementRate !== undefined && <span>互动率 {(s.engagementRate * 100).toFixed(2)}%</span>}
                            {s.lastCollectedAt && (
                                <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                                    更新于 {dayjs(s.lastCollectedAt).format('MM-DD HH:mm')}
                                </span>
                            )}
                        </Space>
                    </List.Item>
                )}
            />
        </div>
    );
};

export const AIHistoryPanel: React.FC<{ detail: ContentAggregatedDetail }> = ({ detail }) => {
    if (detail.aiGenerationHistory.length === 0) return <Empty description="暂无 AI 生成历史" />;
    return (
        <Timeline
            items={detail.aiGenerationHistory.map((h) => ({
                key: h.id,
                color: h.status === 'success' ? 'green' : h.status === 'failed' ? 'red' : 'gray',
                children: (
                    <div>
                        <Space size={6} wrap>
                            <Tag>{h.taskType}</Tag>
                            <Tag>{h.model}</Tag>
                            <Tag color={h.status === 'success' ? 'green' : h.status === 'failed' ? 'red' : 'default'}>
                                {h.status}
                            </Tag>
                            <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                                {dayjs(h.createdAt).format('YYYY-MM-DD HH:mm')}
                            </span>
                        </Space>
                        {h.prompt && <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-secondary)' }}>Prompt: {h.prompt}</div>}
                        {h.outputSummary && <div style={{ marginTop: 4, fontSize: 12 }}>输出: {h.outputSummary}</div>}
                        {(h.durationMs || h.tokenCount || h.cost) && (
                            <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-tertiary)' }}>
                                {h.durationMs && `耗时 ${h.durationMs}ms`}
                                {h.tokenCount && ` · Token ${h.tokenCount}`}
                                {h.cost && ` · 成本 ¥${h.cost.toFixed(4)}`}
                            </div>
                        )}
                    </div>
                ),
            }))}
        />
    );
};

export const TopicsPanel: React.FC<{ detail: ContentAggregatedDetail }> = ({ detail }) => {
    if (detail.relatedTopics.length === 0) return <Empty description="暂无关联选题" />;
    return (
        <List
            dataSource={detail.relatedTopics}
            renderItem={(t) => (
                <List.Item key={t.id}>
                    <Space direction="vertical" size={4} style={{ width: '100%' }}>
                        <Space size={8}>
                            <Tag>{t.status}</Tag>
                            <strong>{t.title}</strong>
                        </Space>
                        {t.relationNote && <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.relationNote}</span>}
                        <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                            {dayjs(t.createdAt).format('YYYY-MM-DD HH:mm')}
                        </span>
                    </Space>
                </List.Item>
            )}
        />
    );
};

export const AssetsPanel: React.FC<{ detail: ContentAggregatedDetail }> = ({ detail }) => {
    if (detail.relatedAssets.length === 0) return <Empty description="暂无关联素材" />;
    return (
        <Row gutter={[12, 12]}>
            {detail.relatedAssets.map((a) => (
                <Col key={a.id} xs={12} sm={8} md={6}>
                    <div
                        style={{
                            background: 'rgba(245, 243, 239, 0.6)',
                            borderRadius: 10, overflow: 'hidden',
                            boxShadow: '0 1px 3px rgba(26,26,30,0.04)',
                        }}
                    >
                        <div style={{ height: 120, background: 'linear-gradient(135deg, #F2F1ED 0%, #E8E7E3 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {a.thumbnailUrl ? (
                                <Image src={a.thumbnailUrl} alt={a.id} preview={{ src: a.fileUrl }} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                                <PictureOutlined style={{ fontSize: 32, color: '#B5B4B0' }} />
                            )}
                        </div>
                        <div style={{ padding: '8px 10px' }}>
                            <Space size={4} wrap>
                                <Tag style={{ margin: 0 }}>{a.relation}</Tag>
                                <Tag style={{ margin: 0 }}>{a.type}</Tag>
                            </Space>
                            {a.tags && a.tags.length > 0 && (
                                <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-tertiary)' }}>
                                    {a.tags.slice(0, 3).join(' / ')}
                                </div>
                            )}
                        </div>
                    </div>
                </Col>
            ))}
        </Row>
    );
};

export const ReviewsPanel: React.FC<{ detail: ContentAggregatedDetail }> = ({ detail }) => {
    if (detail.reviewRecords.length === 0) return <Empty description="暂无审核记录" />;
    return (
        <Timeline
            items={detail.reviewRecords.map((r) => {
                const result = REVIEW_RESULT_LABELS[r.result] || { label: r.result, color: 'default' };
                return {
                    key: r.id,
                    color: r.result === 'pass' ? 'green' : r.result === 'reject' ? 'red' : 'orange',
                    children: (
                        <div>
                            <Space size={6} wrap>
                                <Tag color={result.color}>{result.label}</Tag>
                                <Tag>{REVIEW_LEVEL_LABELS[r.level] || r.level}</Tag>
                                <span style={{ fontSize: 12 }}>{r.reviewer}</span>
                                <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                                    {dayjs(r.reviewedAt).format('YYYY-MM-DD HH:mm')}
                                </span>
                            </Space>
                            {r.comment && <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-secondary)' }}>意见：{r.comment}</div>}
                            {r.autoReport && (r.autoReport.complianceScore !== undefined || (r.autoReport.issues && r.autoReport.issues.length > 0)) && (
                                <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-tertiary)' }}>
                                    {r.autoReport.complianceScore !== undefined && `合规分 ${r.autoReport.complianceScore}`}
                                    {r.autoReport.issues && r.autoReport.issues.length > 0 && ` · 问题 ${r.autoReport.issues.length} 项`}
                                </div>
                            )}
                        </div>
                    ),
                };
            })}
        />
    );
};

export const VersionsPanel: React.FC<{
    detail: ContentAggregatedDetail;
    onCompareVersions?: (from: number, to: number) => void;
}> = ({ detail, onCompareVersions }) => {
    if (detail.versions.length === 0) return <Empty description="暂无版本历史" />;
    const sorted = [...detail.versions].sort((a, b) => b.versionNumber - a.versionNumber);
    return (
        <List
            dataSource={sorted}
            renderItem={(v: ContentVersion, idx) => (
                <List.Item
                    actions={
                        onCompareVersions && idx < sorted.length - 1
                            ? [<Button key="diff" size="small" type="link" onClick={() => onCompareVersions(sorted[idx + 1].versionNumber, v.versionNumber)}>对比上一版</Button>]
                            : undefined
                    }
                >
                    <Space direction="vertical" size={2} style={{ width: '100%' }}>
                        <Space size={6}>
                            <Tag color={v.versionNumber === detail.content.version ? 'green' : 'default'}>v{v.versionNumber}</Tag>
                            {v.changeSummary && <span style={{ fontSize: 12 }}>{v.changeSummary}</span>}
                            <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                                {dayjs(v.createdAt).format('YYYY-MM-DD HH:mm')}
                            </span>
                        </Space>
                        {v.body && (
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)', maxHeight: 80, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {v.body.slice(0, 200)}{v.body.length > 200 ? '...' : ''}
                            </div>
                        )}
                    </Space>
                </List.Item>
            )}
        />
    );
};
