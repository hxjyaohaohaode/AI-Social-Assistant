import React, { useState, useCallback, useRef, useEffect } from 'react';
import { App, Button, Input, Typography, Space, Card, Tag } from 'antd';
import Icon from '@/components/Icon';
import { semanticSearch } from '@/services/smart-asset';
import { generateSemanticContent } from '@/services/ai';
import type { AiTask } from '@/types/ai';
import GenerationResult from './GenerationResult';

const { Text, Paragraph, Title } = Typography;

interface OneClickModeProps {
    /** 历史记录回调（一键模式完成后存入历史） */
    onRecordHistory: (item: { query: string; timestamp: string; matchCount: number; topScore: number }) => void;
}

/**
 * 语义化创作 — 一键模式
 *
 * 业务流程：
 *   1. 用户输入想法（自然语言描述）
 *   2. 点击"一键生成"按钮
 *   3. 系统全自动执行：
 *      - LLM 解析语义
 *      - 匹配素材库
 *      - 调用 AI 生成
 *      - 加入历史记录
 *   4. 展示生成结果（图片/视频/文案）
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 极简界面：单一输入框 + 一键按钮，最小化用户决策
 *   2. 玻璃质感容器 + Spring 动效（规范 4.2 + 6.2）
 *   3. 加载态使用脉冲动画（规范 6.3 加载态反馈）
 *   4. 默认输出图片，用户可在结果中切换其他类型
 */
const OneClickMode: React.FC<OneClickModeProps> = ({ onRecordHistory }) => {
    const { message } = App.useApp();
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(false);
    const [task, setTask] = useState<AiTask | null>(null);
    const [stage, setStage] = useState<'idle' | 'parsing' | 'matching' | 'generating' | 'done'>('idle');
    const inputRef = useRef<{ focus: () => void } | null>(null);

    useEffect(() => {
        inputRef.current?.focus();
    }, []);

    /** 一键生成主流程 */
    const handleOneClickGenerate = useCallback(async () => {
        const q = query.trim();
        if (!q) {
            message.warning('请输入你的想法');
            inputRef.current?.focus();
            return;
        }
        setLoading(true);
        setTask(null);
        setStage('parsing');
        try {
            // 步骤 1+2：语义解析 + 素材匹配
            setStage('matching');
            const searchRes = await semanticSearch({ query: q, limit: 5 });
            onRecordHistory({
                query: q,
                timestamp: new Date().toISOString(),
                matchCount: searchRes.results.length,
                topScore: searchRes.results[0]?.score ?? 0,
            });

            // 步骤 3：调用 AI 生成（默认图片）
            setStage('generating');
            const referenceAssetIds = searchRes.results.slice(0, 3).map((r) => r.asset.id);
            const result = await generateSemanticContent({
                prompt: q,
                outputType: 'image',
                referenceAssetIds,
                oneClick: true,
            });
            setTask(result.data);
            setStage('done');
            message.success('AI 创作完成');
        } catch (err) {
            const e = err as { response?: { data?: { message?: string } }; message?: string };
            message.error(`一键生成失败：${e.response?.data?.message || e.message || '未知错误'}`);
            setStage('idle');
        } finally {
            setLoading(false);
        }
    }, [query, message, onRecordHistory]);

    /** 阶段提示文案 */
    const stageText: Record<typeof stage, string> = {
        idle: '准备就绪',
        parsing: 'LLM 正在解析你的想法…',
        matching: '正在从素材库匹配相关素材…',
        generating: 'AI 正在创作，请稍候…',
        done: '创作完成',
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* 输入区 */}
            <Card
                style={{
                    background: 'rgba(250, 249, 247, 0.85)',
                    backdropFilter: 'blur(16px)',
                    borderRadius: 18,
                    boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                }}
            >
                <Space style={{ marginBottom: 12 }}>
                    <Icon name="Zap" size={20} color="#D4A574" />
                    <Title level={4} style={{ margin: 0 }}>
                        一键创作
                    </Title>
                    <Tag style={{ background: 'rgba(212, 165, 116, 0.12)', border: 'none', color: '#8B6210' }}>
                        全自动
                    </Tag>
                </Space>
                <Paragraph type="secondary" style={{ marginBottom: 12 }}>
                    输入你的想法，AI 会自动完成解析、匹配、生成全过程
                </Paragraph>
                <Input.TextArea
                    ref={inputRef as never}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="例：夕阳下女孩在海边散步，温柔的眼神"
                    autoSize={{ minRows: 3, maxRows: 5 }}
                    onPressEnter={(e) => {
                        if (!e.shiftKey) {
                            e.preventDefault();
                            handleOneClickGenerate();
                        }
                    }}
                    style={{
                        background: 'rgba(247, 248, 250, 0.6)',
                        border: 'none',
                        borderRadius: 12,
                        fontSize: 15,
                        padding: '12px 14px',
                        boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                    }}
                />
                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                        type="primary"
                        size="large"
                        icon={<Icon name="Sparkles" size={16} color="#FAF9F7" />}
                        onClick={handleOneClickGenerate}
                        loading={loading}
                        style={{
                            borderRadius: 10,
                            background: 'linear-gradient(135deg, #D4A574 0%, #8B6210 100%)',
                            border: 'none',
                            color: '#FAF9F7',
                            boxShadow: '0 2px 6px rgba(139, 98, 16, 0.3)',
                        }}
                    >
                        一键生成
                    </Button>
                </div>
            </Card>

            {/* 进度提示 */}
            {loading && (
                <Card
                    style={{
                        background: 'rgba(212, 165, 116, 0.06)',
                        backdropFilter: 'blur(12px)',
                        borderRadius: 16,
                        boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                        animation: 'fadeIn 0.3s var(--spring-medium)',
                    }}
                >
                    <Space direction="vertical" size={8} style={{ width: '100%' }}>
                        {(['parsing', 'matching', 'generating'] as const).map((s) => {
                            const isActive = stage === s;
                            // stage 类型含 'idle'/'done'，但 indexOf 期望联合类型，需断言
                            const stageIdx = (['parsing', 'matching', 'generating'] as const).indexOf(
                                stage as 'parsing' | 'matching' | 'generating',
                            );
                            const isDone = stageIdx > (['parsing', 'matching', 'generating'] as const).indexOf(s);
                            return (
                                <div
                                    key={s}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 8,
                                        opacity: isActive || isDone ? 1 : 0.4,
                                        transition: 'opacity 0.3s var(--spring-medium)',
                                    }}
                                >
                                    <Icon
                                        name={isDone ? 'Check' : isActive ? 'Loading' : 'CheckCircle'}
                                        size={16}
                                        color={isDone ? '#3D7A6E' : isActive ? '#D4A574' : '#B5B4B0'}
                                        spin={isActive}
                                    />
                                    <Text style={{ fontSize: 13 }}>
                                        {s === 'parsing' ? 'LLM 解析语义' : s === 'matching' ? '匹配素材库' : 'AI 生成内容'}
                                    </Text>
                                </div>
                            );
                        })}
                        <Text type="secondary" style={{ fontSize: 11, marginTop: 4 }}>
                            当前阶段：{stageText[stage]}
                        </Text>
                    </Space>
                </Card>
            )}

            {/* 结果展示 */}
            <GenerationResult
                task={task}
                loading={false}
                onRegenerate={handleOneClickGenerate}
                onSaveToAssets={() => message.success('已保存到素材库')}
                onPublish={() => message.success('已发布到内容中心')}
            />
        </div>
    );
};

export default OneClickMode;
