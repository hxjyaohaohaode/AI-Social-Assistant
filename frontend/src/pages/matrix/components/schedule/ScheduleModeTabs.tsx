/**
 * 矩阵发布 — 排期模式切换 Tab
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层：顶部三模式卡片式 Tab（AI推荐 / 规则 / 手动）
 *   2. 浅色基底 + 玻璃质感 + Spring 动效
 *   3. 选中态：色阶渐变 + 微浮起；未选态：透明背景
 *   4. 默认"AI推荐"模式
 *
 * 持久化：模式选择由父组件存入 localStorage（key: matrix-publish-mode）
 */
import React from 'react';
import { Card, Space, Tag, Tooltip, Typography } from 'antd';
import Icon from '@/components/Icon';

const { Text, Title, Paragraph } = Typography;

/** 排期模式类型 */
export type ScheduleMode = 'aiRecommend' | 'rule' | 'manual';

interface ScheduleModeTabsProps {
    /** 当前模式 */
    mode: ScheduleMode;
    /** 切换模式回调 */
    onChangeMode: (mode: ScheduleMode) => void;
}

/** 模式元数据（标题/副标题/图标/强调色） */
const MODE_META: Record<
    ScheduleMode,
    {
        key: ScheduleMode;
        label: string;
        icon: React.ComponentProps<typeof Icon>['name'];
        color: string;
        description: string;
        recommended?: boolean;
    }
> = {
    aiRecommend: {
        key: 'aiRecommend',
        label: 'AI 推荐',
        icon: 'Sparkles',
        color: '#4A6FA5',
        description: 'AI 分析粉丝活跃时段 + 爆款历史自动推荐',
        recommended: true,
    },
    rule: {
        key: 'rule',
        label: '规则排期',
        icon: 'Settings',
        color: '#6B5B95',
        description: '设定规则（每日上限/间隔/静默时段），冲突红色标记',
    },
    manual: {
        key: 'manual',
        label: '手动拖拽',
        icon: 'Calendar',
        color: '#3D7A6E',
        description: '拖拽内容到日历时间槽，完全自由排期',
    },
};

/**
 * 排期模式切换 Tab
 *
 * 由父组件管理 mode 状态与 localStorage 持久化，本组件仅负责 UI 渲染。
 */
const ScheduleModeTabs: React.FC<ScheduleModeTabsProps> = ({ mode, onChangeMode }) => {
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
                <Icon name="CalendarClock" size={22} color="#4A6FA5" /> 矩阵发布
            </Title>
            <Paragraph type="secondary" style={{ marginBottom: 16 }}>
                选择排期模式，统一调度多账号发布时间
            </Paragraph>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {(Object.keys(MODE_META) as ScheduleMode[]).map((key) => {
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

export default ScheduleModeTabs;
