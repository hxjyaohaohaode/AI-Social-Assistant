/**
 * 语义化创作 — 模式切换 Tab
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层：顶部三模式卡片式 Tab（一键 / 分步 / 灵活），默认"分步模式"
 *   2. 浅色基底 + 玻璃质感 + Spring 动效
 *   3. 选中态：色阶渐变 + 微浮起；未选态：透明背景
 *
 * 持久化：模式选择由父组件存入 localStorage（key: semantic-create-mode）
 */
import React from 'react';
import { Card, Space, Tag, Tooltip, Typography } from 'antd';
import Icon from '@/components/Icon';

const { Text, Title, Paragraph } = Typography;

/** 创作模式类型 */
export type CreateMode = 'oneClick' | 'stepByStep' | 'flexible';

interface ModeTabsProps {
    /** 当前模式 */
    mode: CreateMode;
    /** 切换模式回调 */
    onChangeMode: (mode: CreateMode) => void;
}

/** 模式元数据（标题/副标题/图标/强调色） */
const MODE_META: Record<
    CreateMode,
    {
        key: CreateMode;
        label: string;
        icon: React.ComponentProps<typeof Icon>['name'];
        color: string;
        description: string;
        recommended?: boolean;
    }
> = {
    oneClick: {
        key: 'oneClick',
        label: '一键模式',
        icon: 'Zap',
        color: '#D4A574',
        description: '全自动：输入想法 → AI 完成解析、匹配、生成',
    },
    stepByStep: {
        key: 'stepByStep',
        label: '分步模式',
        icon: 'List',
        color: '#4A6FA5',
        description: '可调整：展示匹配素材与推荐方案，确认后生成',
        recommended: true,
    },
    flexible: {
        key: 'flexible',
        label: '灵活模式',
        icon: 'Activity',
        color: '#6B5B95',
        description: '完全可控：跳过自动匹配、自由调整参数',
    },
};

/**
 * 模式切换 Tab
 *
 * 由父组件管理 mode 状态与 localStorage 持久化，本组件仅负责 UI 渲染。
 */
const ModeTabs: React.FC<ModeTabsProps> = ({ mode, onChangeMode }) => {
    return (
        <Card
            style={{
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(16px)',
                borderRadius: 18,
                border: '1px solid rgba(209, 208, 204, 0.2)',
                marginBottom: 16,
                padding: 4,
            }}
        >
            <Title level={3} style={{ marginTop: 4, marginBottom: 4 }}>
                <Icon name="Sparkles" size={22} color="#4A6FA5" /> 语义化创作
            </Title>
            <Paragraph type="secondary" style={{ marginBottom: 16 }}>
                用自然语言描述你想要的画面，AI 会自动解析实体并从素材库匹配最相关的素材
            </Paragraph>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {(Object.keys(MODE_META) as CreateMode[]).map((key) => {
                    const meta = MODE_META[key];
                    const isActive = mode === key;
                    return (
                        <Tooltip key={key} title={meta.description}>
                            <div
                                onClick={() => onChangeMode(key)}
                                style={{
                                    flex: '1 1 200px',
                                    minWidth: 200,
                                    padding: '14px 16px',
                                    borderRadius: 12,
                                    cursor: 'pointer',
                                    background: isActive
                                        ? `linear-gradient(135deg, ${meta.color}14 0%, ${meta.color}08 100%)`
                                        : 'rgba(255, 255, 255, 0.5)',
                                    border: isActive
                                        ? `1px solid ${meta.color}40`
                                        : '1px solid rgba(209, 208, 204, 0.3)',
                                    transition: 'all 0.3s var(--spring-medium)',
                                    transform: isActive ? 'translateY(-1px)' : 'translateY(0)',
                                    boxShadow: isActive
                                        ? `0 4px 10px ${meta.color}14`
                                        : '0 1px 2px rgba(26, 26, 30, 0.04)',
                                }}
                                onMouseEnter={(e) => {
                                    if (!isActive) {
                                        e.currentTarget.style.transform = 'translateY(-1px)';
                                        e.currentTarget.style.boxShadow = '0 4px 10px rgba(26, 26, 30, 0.06)';
                                    }
                                }}
                                onMouseLeave={(e) => {
                                    if (!isActive) {
                                        e.currentTarget.style.transform = 'translateY(0)';
                                        e.currentTarget.style.boxShadow = '0 1px 2px rgba(26, 26, 30, 0.04)';
                                    }
                                }}
                            >
                                <Space size={10} align="center">
                                    <div
                                        style={{
                                            width: 36,
                                            height: 36,
                                            borderRadius: 10,
                                            background: isActive ? meta.color : `${meta.color}14`,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            transition: 'background 0.3s var(--spring-medium)',
                                        }}
                                    >
                                        <Icon
                                            name={meta.icon}
                                            size={18}
                                            color={isActive ? '#FAF9F7' : meta.color}
                                        />
                                    </div>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                            <Text strong style={{ fontSize: 14, color: isActive ? meta.color : '#1A1A1E' }}>
                                                {meta.label}
                                            </Text>
                                            {meta.recommended && (
                                                <Tag
                                                    style={{
                                                        margin: 0,
                                                        padding: '0 6px',
                                                        fontSize: 10,
                                                        background: `${meta.color}14`,
                                                        border: 'none',
                                                        color: meta.color,
                                                        borderRadius: 4,
                                                    }}
                                                >
                                                    推荐
                                                </Tag>
                                            )}
                                        </div>
                                        <Text
                                            type="secondary"
                                            style={{ fontSize: 11, display: 'block', marginTop: 2 }}
                                        >
                                            {meta.description}
                                        </Text>
                                    </div>
                                </Space>
                            </div>
                        </Tooltip>
                    );
                })}
            </div>
        </Card>
    );
};

export default ModeTabs;
