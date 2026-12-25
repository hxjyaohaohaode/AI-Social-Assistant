/**
 * AiScriptPanel —— 任务详情页右栏：AI 话术生成面板
 *
 * 设计意图：
 *   - 非对称构图右栏，sticky 定位随滚动保持可见
 *   - 风格选择器（专业/亲和/简洁/说服）嵌入 Card extra 区
 *   - 生成结果分区展示：推荐话术（燕麦白底）+ 备选列表（灰白底）
 *   - 支持一键复制推荐话术为实际话术
 *   - 无新生成结果时回退展示历史 aiScript
 *
 * 从 task-detail.tsx 抽离以满足 ≤300 行约束。
 */
import React from 'react';
import { App, Card, Button, Select, Spin, Tag, Typography, Space } from 'antd';
import Icon from '@/components/Icon';
import type { FollowupTask, ScriptResult } from '@/types/customer-followup';
import { styleOptions } from '../constants';

const { Text, Paragraph } = Typography;

export interface AiScriptPanelProps {
    scriptStyle: string;
    onScriptStyleChange: (style: string) => void;
    scriptLoading: boolean;
    scriptResult: ScriptResult | null;
    task: FollowupTask;
    onGenerate: () => void;
    onUseAsActual: (script: string) => void;
}

const AiScriptPanel: React.FC<AiScriptPanelProps> = ({
    scriptStyle, onScriptStyleChange, scriptLoading, scriptResult,
    task, onGenerate, onUseAsActual,
}) => {
    const { message } = App.useApp();

    const handleCopyAsActual = () => {
        if (!scriptResult) return;
        onUseAsActual(scriptResult.recommended);
        message.success('已复制到实际话术');
    };

    return (
        <Card
            style={{ borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)', position: 'sticky', top: 80 }}
            title={
                <Space>
                    <Icon name="Sparkles" size={14} />
                    <span>AI 话术生成</span>
                </Space>
            }
            extra={
                <Select
                    value={scriptStyle}
                    onChange={onScriptStyleChange}
                    size="small"
                    style={{ width: 90 }}
                    options={styleOptions}
                />
            }
        >
            <Button
                block
                type="primary"
                loading={scriptLoading}
                onClick={onGenerate}
                icon={<Icon name="Wand" size={14} />}
            >
                {scriptLoading ? '生成中...' : '生成话术'}
            </Button>

            {scriptLoading && (
                <div style={{ textAlign: 'center', padding: 24 }}>
                    <Spin tip="AI 正在分析任务上下文..." />
                </div>
            )}

            {!scriptLoading && scriptResult && (
                <div style={{ marginTop: 12 }}>
                    <div style={{ padding: 12, background: '#F5F3EF', borderRadius: 8, marginBottom: 8 }}>
                        <Tag color="#9B6DD1" style={{ marginBottom: 6 }}>
                            <Icon name="Star" size={10} style={{ marginRight: 2 }} />推荐
                        </Tag>
                        <Paragraph style={{ marginBottom: 0, fontSize: 13 }}>
                            {scriptResult.recommended}
                        </Paragraph>
                    </div>
                    {scriptResult.alternatives.length > 0 && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 12 }}>备选（{scriptResult.alternatives.length}）</Text>
                            {scriptResult.alternatives.map((alt, idx) => (
                                <div
                                    key={idx}
                                    style={{ marginTop: 6, padding: 8, background: '#F7F8FA', borderRadius: 6, fontSize: 12, color: '#6B6A66' }}
                                >
                                    {idx + 1}. {alt}
                                </div>
                            ))}
                        </div>
                    )}
                    <Button
                        size="small"
                        type="link"
                        icon={<Icon name="Copy" size={12} />}
                        onClick={handleCopyAsActual}
                    >
                        复制为实际话术
                    </Button>
                </div>
            )}

            {!scriptLoading && !scriptResult && task.aiScript && (
                <div style={{ marginTop: 12, padding: 12, background: '#F5F3EF', borderRadius: 8 }}>
                    <Text type="secondary" style={{ fontSize: 11 }}>已生成话术</Text>
                    <Paragraph style={{ marginBottom: 0, fontSize: 13, marginTop: 4 }}>{task.aiScript}</Paragraph>
                </div>
            )}
        </Card>
    );
};

export default AiScriptPanel;
