/**
 * 智能素材库 — 语义化创作页（主入口，三模式 Tab 切换）
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层：顶部 Tab 切换三模式（一键 / 分步 / 灵活），默认"分步模式"
 *   2. 展开层：三种模式各自独立的创作界面（见 components/）
 *   3. 深化层：底部共享历史记录区域
 *   4. 浅色基底 + 无边框 + 玻璃质感容器 + 非对称构图
 *   5. Spring 动效，模式切换平滑过渡
 *
 * 模式说明：
 *   - 一键模式（oneClick）：全自动 LLM 解析 + 匹配 + 生成 + 存历史
 *   - 分步模式（stepByStep，默认）：展示匹配素材 + 推荐方案，用户确认后生成
 *   - 灵活模式（flexible）：用户可在任何环节介入
 *
 * 持久化：模式选择存入 localStorage（key: semantic-create-mode）
 *
 * 后端接口：
 *   - POST /api/smart-assets/semantic-search
 *   - POST /api/ai-studio/generate
 */
import React, { useState, useCallback, useEffect } from 'react';
import { Card, Space, Typography, Tag } from 'antd';
import Icon from '@/components/Icon';
import ModeTabs, { type CreateMode } from './components/ModeTabs';
import OneClickMode from './components/OneClickMode';
import StepByStepMode from './components/StepByStepMode';
import FlexibleMode from './components/FlexibleMode';

const { Text } = Typography;

/** localStorage 持久化键 */
const MODE_STORAGE_KEY = 'semantic-create-mode';

/** 历史记录项（三模式共享，类型与各模式组件 onRecordHistory 回调参数一致） */
interface HistoryItem {
    query: string;
    timestamp: string;
    matchCount: number;
    topScore: number;
}

/** 三模式组件共享的 props 类型（确保 onRecordHistory 签名一致） */
interface ModeSharedProps {
    onRecordHistory: (item: HistoryItem) => void;
}

/** 从 localStorage 读取上次选择的模式（带回退） */
const loadMode = (): CreateMode => {
    try {
        const saved = localStorage.getItem(MODE_STORAGE_KEY);
        if (saved === 'oneClick' || saved === 'stepByStep' || saved === 'flexible') {
            return saved;
        }
    } catch {
        // localStorage 异常时回退到默认
    }
    return 'stepByStep';
};

/**
 * 语义化创作页主入口
 *
 * 架构：
 *   - 顶部 Tab 切换三模式（持久化到 localStorage）
 *   - 中部模式区（动态渲染对应组件）
 *   - 底部历史记录区（三模式共享，通过 onRecordHistory 回调写入）
 */
const SemanticCreatePage: React.FC = () => {
    const [mode, setMode] = useState<CreateMode>('stepByStep');
    const [history, setHistory] = useState<HistoryItem[]>([]);

    /** 初始化：从 localStorage 读取上次模式 */
    useEffect(() => {
        setMode(loadMode());
    }, []);

    /** 切换模式并持久化 */
    const handleModeChange = useCallback((next: CreateMode) => {
        setMode(next);
        try {
            localStorage.setItem(MODE_STORAGE_KEY, next);
        } catch {
            // localStorage 写入失败时静默降级（不影响业务）
        }
    }, []);

    /** 三模式共享的历史记录回调（保留最近 10 条） */
    const handleRecordHistory = useCallback((item: HistoryItem) => {
        setHistory((prev) => [item, ...prev.slice(0, 9)]);
    }, []);

    /** 渲染当前模式组件 */
    const renderMode = () => {
        const props: ModeSharedProps = { onRecordHistory: handleRecordHistory };
        switch (mode) {
            case 'oneClick':
                return <OneClickMode {...props} />;
            case 'flexible':
                return <FlexibleMode {...props} />;
            case 'stepByStep':
            default:
                return <StepByStepMode {...props} />;
        }
    };

    /** 渲染底部历史记录区（深化层） */
    const renderHistory = () => {
        if (history.length === 0) return null;
        return (
            <Card
                title={
                    <Space size={8}>
                        <Icon name="History" size={16} color="#4A6FA5" />
                        <span>历史记录（{history.length}）</span>
                    </Space>
                }
                style={{
                    marginTop: 16,
                    background: 'rgba(245, 243, 239, 0.6)',
                    backdropFilter: 'blur(8px)',
                    borderRadius: 14,
                    boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                }}
            >
                <Space direction="vertical" style={{ width: '100%' }} size={8}>
                    {history.map((h, idx) => (
                        <div
                            key={`${h.timestamp}-${idx}`}
                            style={{
                                padding: '8px 12px',
                                background: 'rgba(245, 243, 239, 0.72)',
                                borderRadius: 8,
                                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                                transition:
                                    'transform 0.25s var(--spring-medium), box-shadow 0.25s var(--spring-medium)',
                                animation: `pageEnter 0.4s ${Math.min(idx, 8) * 40}ms var(--spring-medium) both`,
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.transform = 'translateX(2px)';
                                e.currentTarget.style.boxShadow = '0 4px 10px rgba(26, 26, 30, 0.06)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.transform = 'translateX(0)';
                                e.currentTarget.style.boxShadow = '0 1px 2px rgba(26, 26, 30, 0.04)';
                            }}
                        >
                            <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                                <Text ellipsis style={{ maxWidth: '60%' }}>
                                    {h.query}
                                </Text>
                                <Space size={8}>
                                    <Tag style={{ margin: 0 }}>{h.matchCount} 项匹配</Tag>
                                    {h.topScore > 0 && (
                                        <Tag color="blue" style={{ margin: 0 }}>
                                            最高 {Math.round(h.topScore * 100)}%
                                        </Tag>
                                    )}
                                    <Text type="secondary" style={{ fontSize: 11 }}>
                                        {new Date(h.timestamp).toLocaleTimeString()}
                                    </Text>
                                </Space>
                            </Space>
                        </div>
                    ))}
                </Space>
            </Card>
        );
    };

    return (
        <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
            <ModeTabs mode={mode} onChangeMode={handleModeChange} />
            {renderMode()}
            {renderHistory()}
        </div>
    );
};

export default SemanticCreatePage;
