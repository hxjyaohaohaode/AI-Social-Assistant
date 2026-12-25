/**
 * 矩阵发布 — AI 推荐模式（默认）
 *
 * 业务流程：
 *   1. AI 分析粉丝活跃时段 + 历史爆款时间窗口，自动推荐 Top3 时段
 *   2. 用户点击"采用"按钮选中某个时段，或点击"刷新"重新生成
 *   3. 选中后回调 onChangeScheduledTime，由主入口统一发布
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 玻璃质感卡片 + Spring 动效
 *   2. 推荐分数用色阶 + 进度条直观展示
 *   3. 浅色基底 + 灰度调和非对称构图
 *
 * 后端接口：GET /api/publish/recommended-time
 */
import React, { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Empty, Space, Tag, Typography, Spin } from 'antd';
import dayjs from 'dayjs';
import Icon from '@/components/Icon';
import { getRecommendedTime, type RecommendedTimeSlot } from '@/services/publish';
import type { PlatformAccount } from '@/types/account';

const { Text, Paragraph } = Typography;

interface AIRecommendModeProps {
    /** 已选账号（用于按平台过滤推荐） */
    accounts: PlatformAccount[];
    selectedAccountIds: string[];
    /** 当前已选时段 */
    scheduledTime: dayjs.Dayjs | null;
    /** 时段变更回调 */
    onChangeScheduledTime: (time: dayjs.Dayjs | null) => void;
}

/** 平台中文名 */
const PLATFORM_LABEL: Record<string, string> = {
    douyin: '抖音',
    xiaohongshu: '小红书',
    wechat_channel: '微信视频号',
};

/** 将后端返回的 time 字符串（如 "19:30" 或 ISO 时间）转为今日对应 dayjs */
const parseTimeSlot = (time: string): dayjs.Dayjs | null => {
    // 纯时分格式 HH:mm
    if (/^\d{1,2}:\d{2}$/.test(time)) {
        const [h, m] = time.split(':').map(Number);
        return dayjs().hour(h).minute(m).second(0).millisecond(0);
    }
    // ISO 字符串
    const parsed = dayjs(time);
    return parsed.isValid() ? parsed : null;
};

/**
 * AI 推荐模式
 *
 * 默认进入时自动拉取推荐时段，按平台分组展示。
 * 用户可点击采用某时段或刷新重新生成。
 */
const AIRecommendMode: React.FC<AIRecommendModeProps> = ({
    accounts,
    selectedAccountIds,
    scheduledTime,
    onChangeScheduledTime,
}) => {
    const { message } = App.useApp();
    const [loading, setLoading] = useState(false);
    const [groupedSlots, setGroupedSlots] = useState<Array<{
        platform: string;
        slots: RecommendedTimeSlot[];
    }>>([]);

    /** 拉取推荐时段 */
    const fetchRecommended = useCallback(async () => {
        setLoading(true);
        try {
            const res = await getRecommendedTime();
            // 服务端字段为 recommendedTimes，组件状态字段为 slots，需做映射
            const items = res.data?.items ?? [];
            setGroupedSlots(items.map((g) => ({ platform: g.platform, slots: g.recommendedTimes })));
        } catch (err) {
            const e = err as { response?: { data?: { message?: string } }; message?: string };
            message.error(`获取推荐时段失败：${e.response?.data?.message || e.message || '未知错误'}`);
        } finally {
            setLoading(false);
        }
    }, [message]);

    /** 初始化加载 */
    useEffect(() => {
        fetchRecommended();
    }, [fetchRecommended]);

    /** 选中某个时段 */
    const handlePick = (slot: RecommendedTimeSlot) => {
        const time = parseTimeSlot(slot.time);
        if (time) {
            onChangeScheduledTime(time);
            message.success(`已采用 ${slot.time} 时段（${slot.reason}）`);
        } else {
            message.warning(`时段格式异常：${slot.time}`);
        }
    };

    /** 选中态判断 */
    const isSlotSelected = (slot: RecommendedTimeSlot): boolean => {
        if (!scheduledTime) return false;
        const slotTime = parseTimeSlot(slot.time);
        if (!slotTime) return false;
        return scheduledTime.format('HH:mm') === slotTime.format('HH:mm');
    };

    /** 渲染分数条 */
    const renderScoreBar = (score: number) => {
        const percent = Math.round(score * 100);
        const color = score >= 0.8 ? '#3D7A6E' : score >= 0.6 ? '#D4A574' : '#8E8D89';
        return (
            <div
                style={{
                    width: '100%',
                    height: 4,
                    background: 'rgba(209, 208, 204, 0.3)',
                    borderRadius: 2,
                    marginTop: 6,
                    overflow: 'hidden',
                }}
            >
                <div
                    style={{
                        width: `${percent}%`,
                        height: '100%',
                        background: color,
                        borderRadius: 2,
                        transition: 'width 0.4s var(--spring-medium)',
                    }}
                />
            </div>
        );
    };

    /** 已选账号所覆盖的平台 */
    const selectedPlatforms = Array.from(
        new Set(
            accounts
                .filter((a) => selectedAccountIds.includes(a.id))
                .map((a) => a.platform),
        ),
    );

    return (
        <Card
            title={
                <Space>
                    <Icon name="Sparkles" size={16} color="#4A6FA5" />
                    <span>AI 智能推荐时段</span>
                    <Tag style={{ background: 'rgba(74, 111, 165, 0.08)', border: 'none', color: '#4A6FA5' }}>
                        基于粉丝活跃 + 爆款历史
                    </Tag>
                </Space>
            }
            extra={
                <Button
                    size="small"
                    icon={<Icon name="Refresh" size={14} />}
                    onClick={fetchRecommended}
                    loading={loading}
                >
                    刷新推荐
                </Button>
            }
            style={{
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                border: '1px solid rgba(209, 208, 204, 0.2)',
            }}
        >
            {loading ? (
                <div style={{ textAlign: 'center', padding: 32 }}>
                    <Spin size="large" />
                    <Paragraph style={{ marginTop: 12, color: 'var(--text-secondary)' }}>
                        AI 正在分析粉丝活跃数据与历史爆款时段…
                    </Paragraph>
                </div>
            ) : groupedSlots.length === 0 ? (
                <Empty description="暂无推荐时段，请稍后重试" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                    {selectedPlatforms.length > 0 && (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            当前所选账号覆盖平台：
                            {selectedPlatforms.map((p) => PLATFORM_LABEL[p] || p).join('、')}
                        </Text>
                    )}
                    {groupedSlots.map((group) => (
                        <div key={group.platform}>
                            <Space style={{ marginBottom: 8 }}>
                                <Tag
                                    style={{
                                        background: 'rgba(74, 111, 165, 0.1)',
                                        border: 'none',
                                        color: '#4A6FA5',
                                        fontWeight: 500,
                                    }}
                                >
                                    {PLATFORM_LABEL[group.platform] || group.platform}
                                </Tag>
                                <Text type="secondary" style={{ fontSize: 11 }}>
                                    共 {group.slots.length} 个推荐时段
                                </Text>
                            </Space>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
                                {group.slots.map((slot, idx) => {
                                    const selected = isSlotSelected(slot);
                                    return (
                                        <div
                                            key={`${group.platform}-${slot.time}-${idx}`}
                                            onClick={() => handlePick(slot)}
                                            style={{
                                                padding: '12px 14px',
                                                borderRadius: 10,
                                                cursor: 'pointer',
                                                background: selected
                                                    ? 'rgba(74, 111, 165, 0.08)'
                                                    : 'rgba(255, 255, 255, 0.5)',
                                                border: selected
                                                    ? '1px solid rgba(74, 111, 165, 0.4)'
                                                    : '1px solid rgba(209, 208, 204, 0.3)',
                                                transition: 'all 0.3s var(--spring-medium)',
                                            }}
                                            onMouseEnter={(e) => {
                                                if (!selected) {
                                                    e.currentTarget.style.transform = 'translateY(-2px)';
                                                    e.currentTarget.style.boxShadow = '0 4px 10px rgba(26, 26, 30, 0.06)';
                                                }
                                            }}
                                            onMouseLeave={(e) => {
                                                if (!selected) {
                                                    e.currentTarget.style.transform = 'translateY(0)';
                                                    e.currentTarget.style.boxShadow = 'none';
                                                }
                                            }}
                                        >
                                            <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                                                <Text strong style={{ fontSize: 16, color: selected ? '#4A6FA5' : '#1A1A1E' }}>
                                                    {slot.time}
                                                </Text>
                                                {selected && (
                                                    <Tag
                                                        style={{
                                                            margin: 0,
                                                            background: '#4A6FA5',
                                                            border: 'none',
                                                            color: '#FAF9F7',
                                                            fontSize: 11,
                                                        }}
                                                    >
                                                        <Icon name="Check" size={10} color="#FAF9F7" /> 已采用
                                                    </Tag>
                                                )}
                                            </Space>
                                            <Text
                                                type="secondary"
                                                style={{ fontSize: 11, display: 'block', marginTop: 4 }}
                                            >
                                                {slot.reason}
                                            </Text>
                                            {renderScoreBar(slot.score)}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                    {scheduledTime && (
                        <div
                            style={{
                                marginTop: 8,
                                padding: '8px 12px',
                                background: 'rgba(61, 122, 110, 0.08)',
                                borderRadius: 8,
                                border: '1px solid rgba(61, 122, 110, 0.2)',
                            }}
                        >
                            <Text style={{ fontSize: 12, color: '#3D7A6E' }}>
                                <Icon name="Clock" size={12} color="#3D7A6E" /> 当前已选时段：
                                {scheduledTime.format('YYYY-MM-DD HH:mm')}
                            </Text>
                        </div>
                    )}
                </Space>
            )}
        </Card>
    );
};

export default AIRecommendMode;
