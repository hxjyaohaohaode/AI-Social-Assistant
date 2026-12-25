import React, { useState } from 'react';
import { App, Select, Input, Button, Tabs, Card, Tag, Space, Spin } from 'antd';
import {
    PlayCircleOutlined,
    CopyOutlined,
} from '@ant-design/icons';
import {
    runPlayground,
    type PlaygroundResult,
} from '@/services/model-config';

/**
 * 模型测试场
 *
 * 功能：
 * - 选择模型 + 输入 prompt + 执行测试
 * - 显示返回结果 + 耗时 + token 数
 * - 对比测试：同时调用多个模型对比
 * - 不占用配额
 */

const { TextArea } = Input;

const TestPlayground: React.FC<{ modelIds: string[] }> = ({ modelIds }) => {
    const { message } = App.useApp();
    const [mode, setMode] = useState<'single'>('single');
    const [selectedModel, setSelectedModel] = useState<string | undefined>(modelIds[0]);

    const [prompt, setPrompt] = useState('请用一句话介绍顺势而为 AI 矩阵系统。');
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<PlaygroundResult | null>(null);


    const handleSingleRun = async () => {
        if (!selectedModel) {
            message.warning('请选择模型');
            return;
        }
        if (!prompt.trim()) {
            message.warning('请输入测试 prompt');
            return;
        }
        setLoading(true);
        setResult(null);
        try {
            const res = await runPlayground({ modelId: selectedModel, prompt });
            setResult(res.data);
            message.success(`测试完成，耗时 ${res.data.durationMs}ms`);
        } catch {
            message.error('模型测试失败，请检查 Provider 配置或网络后重试');
        } finally {
            setLoading(false);
        }
    };


    return (
        <div>
            <Tabs
                size="small"
                activeKey={mode}
                onChange={(k) => setMode(k as 'single')}
                items={[
                    {
                        key: 'single',
                        label: '单模型测试',
                        children: (
                            <Space direction="vertical" style={{ width: '100%' }} size={12}>
                                <Select
                                    style={{ width: '100%' }}
                                    placeholder="选择模型"
                                    value={selectedModel}
                                    onChange={setSelectedModel}
                                    options={modelIds.map((id) => ({ label: id, value: id }))}
                                    showSearch
                                />
                                <TextArea
                                    rows={4}
                                    value={prompt}
                                    onChange={(e) => setPrompt(e.target.value)}
                                    placeholder="输入测试 prompt..."
                                />
                                <Button
                                    type="primary"
                                    icon={React.createElement(PlayCircleOutlined)}
                                    loading={loading}
                                    onClick={handleSingleRun}
                                >
                                    执行测试（不占用配额）
                                </Button>
                                {loading && <Spin tip="正在调用模型..." />}
                                {result && (
                                    <Card
                                        size="small"
                                        title={
                                            <Space>
                                                <Tag color="blue">{result.model}</Tag>
                                                <span style={{ fontSize: 12, color: 'var(--color-text-tertiary, #8e8d89)' }}>
                                                    耗时 {result.durationMs}ms · ↑{result.inputTokens} ↓{result.outputTokens}
                                                </span>
                                            </Space>
                                        }
                                        extra={
                                            <Button
                                                size="small"
                                                type="text"
                                                icon={React.createElement(CopyOutlined)}
                                                onClick={() => {
                                                    navigator.clipboard?.writeText(result.content);
                                                    message.success('已复制');
                                                }}
                                            />
                                        }
                                    >
                                        <pre
                                            style={{
                                                whiteSpace: 'pre-wrap',
                                                wordBreak: 'break-word',
                                                margin: 0,
                                                fontSize: 13,
                                                lineHeight: 1.6,
                                                fontFamily: 'inherit',
                                            }}
                                        >
                                            {result.content}
                                        </pre>
                                    </Card>
                                )}
                            </Space>
                        ),
                    },
                ]}
            />
        </div>
    );
};

export default TestPlayground;
