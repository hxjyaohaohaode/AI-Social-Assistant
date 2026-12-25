/**
 * 矩阵发布 — 规则模式
 *
 * 业务流程：
 *   1. 用户设定排期规则：每天最多 3 条、间隔 ≥ 2 小时、避开 23-7 点
 *   2. 选择目标日期
 *   3. 系统在规则内排期，并标记已有发布记录造成的冲突（红色）
 *   4. 用户点击可用时段完成选择
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 浅色基底 + 灰度调和 + 玻璃质感容器
 *   2. 冲突时段红色标记（柔和珊瑚红，非纯硬色）
 *   3. 可用时段绿色提示（柔和青绿）
 *
 * 后端接口：GET /api/publish/records（用于冲突检测）
 */
import React, { useMemo, useState } from 'react';
import { Card, DatePicker, Space, Tag, Typography, InputNumber, Switch, Tooltip } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import Icon from '@/components/Icon';
import type { PublishTask } from '@/services/publish';
import {
    DEFAULT_RULE,
    generateHourlySlots,
    isQuietHour,
    statusStyle,
    type ScheduleRule,
    type SlotStatus,
} from './ruleUtils';

const { Text, Paragraph } = Typography;

interface RuleModeProps {
    /** 已有发布记录（用于冲突检测） */
    records: PublishTask[];
    /** 当前已选时段 */
    scheduledTime: Dayjs | null;
    /** 时段变更回调 */
    onChangeScheduledTime: (time: Dayjs | null) => void;
}

/**
 * 规则模式
 *
 * 默认规则：每天最多 3 条、间隔 ≥ 2 小时、避开 23-7 点。
 * 用户可调整规则参数，系统自动重新计算可用时段。
 */
const RuleMode: React.FC<RuleModeProps> = ({ records, scheduledTime, onChangeScheduledTime }) => {
    const [rule, setRule] = useState<ScheduleRule>(DEFAULT_RULE);
    const [selectedDate, setSelectedDate] = useState<Dayjs>(dayjs());

    /** 当日已有发布记录 */
    const sameDayRecords = useMemo(() => {
        if (!selectedDate) return [];
        return records.filter((r) => {
            const ref = r.scheduledAt || r.publishedAt || r.createdAt;
            return dayjs(ref).isSame(selectedDate, 'day');
        });
    }, [records, selectedDate]);

    /** 计算每个小时槽的状态：available / quiet / conflict / limit-exceeded */
    const slotStatuses = useMemo(() => {
        const slots = generateHourlySlots(selectedDate);
        return slots.map((slot) => {
            const hour = slot.hour();
            // 静默时段
            if (rule.enabled && isQuietHour(hour, rule)) {
                return { slot, status: 'quiet' as const, reason: '静默时段' };
            }
            // 当日已有记录 + 间隔过近 = 冲突
            const tooClose = sameDayRecords.some((r) => {
                const ref = r.scheduledAt || r.publishedAt || r.createdAt;
                const refTime = dayjs(ref);
                const diffHours = Math.abs(refTime.diff(slot, 'hour', true));
                return diffHours < rule.minGapHours;
            });
            if (rule.enabled && tooClose) {
                return { slot, status: 'conflict' as const, reason: `与已有记录间隔不足 ${rule.minGapHours} 小时` };
            }
            // 当日记录数超限
            if (rule.enabled && sameDayRecords.length >= rule.maxPerDay) {
                return { slot, status: 'conflict' as const, reason: `当日已达 ${rule.maxPerDay} 条上限` };
            }
            return { slot, status: 'available' as const, reason: '可用' };
        });
    }, [selectedDate, sameDayRecords, rule]);

    /** 选中某时段 */
    const handlePick = (status: SlotStatus, slot: Dayjs) => {
        if (status !== 'available') return;
        onChangeScheduledTime(slot);
    };

    /** 选中态判断 */
    const isSelected = (slot: Dayjs): boolean => {
        if (!scheduledTime) return false;
        return scheduledTime.format('YYYY-MM-DD HH:mm') === slot.format('YYYY-MM-DD HH:mm');
    };

    return (
        <Card
            title={
                <Space>
                    <Icon name="Settings" size={16} color="#6B5B95" />
                    <span>规则排期</span>
                    <Tag style={{ background: 'rgba(107, 91, 149, 0.1)', border: 'none', color: '#6B5B95' }}>
                        规则约束 + 冲突检测
                    </Tag>
                </Space>
            }
            style={{
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                border: '1px solid rgba(209, 208, 204, 0.2)',
            }}
        >
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
                {/* 规则配置区 */}
                <div
                    style={{
                        padding: '12px 14px',
                        background: 'rgba(255, 255, 255, 0.5)',
                        borderRadius: 10,
                        border: '1px solid rgba(209, 208, 204, 0.2)',
                    }}
                >
                    <Space style={{ width: '100%', justifyContent: 'space-between', marginBottom: 10 }}>
                        <Space>
                            <Icon name="Info" size={14} color="#6B5B95" />
                            <Text strong style={{ fontSize: 13 }}>排期规则</Text>
                        </Space>
                        <Switch
                            checked={rule.enabled}
                            onChange={(checked) => setRule((prev) => ({ ...prev, enabled: checked }))}
                            size="small"
                        />
                    </Space>
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', opacity: rule.enabled ? 1 : 0.5 }}>
                        <Space size={6}>
                            <Text type="secondary" style={{ fontSize: 12 }}>每天最多</Text>
                            <InputNumber
                                min={1}
                                max={20}
                                value={rule.maxPerDay}
                                onChange={(v) => setRule((prev) => ({ ...prev, maxPerDay: v ?? 3 }))}
                                size="small"
                                style={{ width: 60 }}
                            />
                            <Text type="secondary" style={{ fontSize: 12 }}>条</Text>
                        </Space>
                        <Space size={6}>
                            <Text type="secondary" style={{ fontSize: 12 }}>间隔 ≥</Text>
                            <InputNumber
                                min={0}
                                max={12}
                                value={rule.minGapHours}
                                onChange={(v) => setRule((prev) => ({ ...prev, minGapHours: v ?? 2 }))}
                                size="small"
                                style={{ width: 60 }}
                            />
                            <Text type="secondary" style={{ fontSize: 12 }}>小时</Text>
                        </Space>
                        <Space size={6}>
                            <Text type="secondary" style={{ fontSize: 12 }}>避开</Text>
                            <InputNumber
                                min={0}
                                max={23}
                                value={rule.quietStartHour}
                                onChange={(v) => setRule((prev) => ({ ...prev, quietStartHour: v ?? 23 }))}
                                size="small"
                                style={{ width: 50 }}
                            />
                            <Text type="secondary" style={{ fontSize: 12 }}>-</Text>
                            <InputNumber
                                min={0}
                                max={23}
                                value={rule.quietEndHour}
                                onChange={(v) => setRule((prev) => ({ ...prev, quietEndHour: v ?? 7 }))}
                                size="small"
                                style={{ width: 50 }}
                            />
                            <Text type="secondary" style={{ fontSize: 12 }}>点</Text>
                        </Space>
                    </div>
                </div>

                {/* 日期选择 */}
                <Space>
                    <Icon name="Calendar" size={14} color="#4A6FA5" />
                    <Text style={{ fontSize: 13 }}>排期日期：</Text>
                    <DatePicker
                        value={selectedDate}
                        onChange={(d) => d && setSelectedDate(d)}
                        allowClear={false}
                        disabledDate={(current) => current && current.isBefore(dayjs().startOf('day'))}
                    />
                    <Tag style={{ background: 'rgba(74, 111, 165, 0.08)', border: 'none', color: '#4A6FA5' }}>
                        当日已有 {sameDayRecords.length} 条记录
                    </Tag>
                </Space>

                {/* 时段网格 */}
                <Paragraph type="secondary" style={{ fontSize: 11, marginBottom: 8 }}>
                    点击下方可用时段（青绿）即可选中；红色为冲突时段；灰色为静默时段
                </Paragraph>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(80px, 1fr))', gap: 8 }}>
                    {slotStatuses.map(({ slot, status, reason }) => {
                        const style = statusStyle[status];
                        const selected = isSelected(slot);
                        const isAvailable = status === 'available';
                        return (
                            <Tooltip key={slot.valueOf()} title={reason}>
                                <div
                                    onClick={() => handlePick(status, slot)}
                                    style={{
                                        padding: '10px 6px',
                                        borderRadius: 8,
                                        textAlign: 'center',
                                        background: selected ? '#4A6FA5' : style.bg,
                                        border: selected ? '1px solid #4A6FA5' : style.border,
                                        color: selected ? '#FAF9F7' : style.color,
                                        cursor: isAvailable ? 'pointer' : 'not-allowed',
                                        transition: 'all 0.25s var(--spring-medium)',
                                        opacity: isAvailable ? 1 : 0.7,
                                    }}
                                    onMouseEnter={(e) => {
                                        if (isAvailable && !selected) {
                                            e.currentTarget.style.background = style.hover;
                                            e.currentTarget.style.transform = 'translateY(-1px)';
                                        }
                                    }}
                                    onMouseLeave={(e) => {
                                        if (isAvailable && !selected) {
                                            e.currentTarget.style.background = style.bg;
                                            e.currentTarget.style.transform = 'translateY(0)';
                                        }
                                    }}
                                >
                                    <div style={{ fontSize: 14, fontWeight: 500 }}>
                                        {slot.format('HH:00')}
                                    </div>
                                    <div style={{ fontSize: 10, marginTop: 2, opacity: 0.8 }}>
                                        {selected ? '已选' : status === 'available' ? '可用' : status === 'quiet' ? '静默' : '冲突'}
                                    </div>
                                </div>
                            </Tooltip>
                        );
                    })}
                </div>

                {scheduledTime && (
                    <div
                        style={{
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
        </Card>
    );
};

export default RuleMode;
