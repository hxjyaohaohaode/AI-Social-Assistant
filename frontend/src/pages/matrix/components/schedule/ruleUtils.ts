import type { Dayjs } from 'dayjs';

/**
 * 排期规则（用户可调整）
 */
export interface ScheduleRule {
    /** 每天最多发布条数 */
    maxPerDay: number;
    /** 两条之间最小间隔（小时） */
    minGapHours: number;
    /** 禁用时段起点（小时） */
    quietStartHour: number;
    /** 禁用时段终点（小时） */
    quietEndHour: number;
    /** 是否启用规则 */
    enabled: boolean;
}

/**
 * 默认规则：每天最多 3 条、间隔 ≥ 2 小时、避开 23-7 点
 */
export const DEFAULT_RULE: ScheduleRule = {
    maxPerDay: 3,
    minGapHours: 2,
    quietStartHour: 23,
    quietEndHour: 7,
    enabled: true,
};

/**
 * 生成一天内的可选时段（每小时一个槽，从 0 点到 23 点）
 */
export const generateHourlySlots = (date: Dayjs): Dayjs[] => {
    const slots: Dayjs[] = [];
    for (let h = 0; h < 24; h++) {
        slots.push(date.hour(h).minute(0).second(0).millisecond(0));
    }
    return slots;
};

/**
 * 判断某时段是否落在静默时段内
 *
 * 支持两种情况：
 *   - 普通时段：quietStartHour < quietEndHour，如 8-12
 *   - 跨夜时段：quietStartHour > quietEndHour，如 23-7
 */
export const isQuietHour = (hour: number, rule: ScheduleRule): boolean => {
    if (rule.quietStartHour < rule.quietEndHour) {
        return hour >= rule.quietStartHour && hour < rule.quietEndHour;
    }
    // 跨夜：如 23-7
    return hour >= rule.quietStartHour || hour < rule.quietEndHour;
};

/** 时段状态枚举 */
export type SlotStatus = 'available' | 'quiet' | 'conflict';

/** 状态颜色映射（柔和色，符合纯硬色禁令） */
export const statusStyle: Record<SlotStatus, { bg: string; border: string; color: string; hover: string }> = {
    available: {
        bg: 'rgba(61, 122, 110, 0.06)',
        border: '1px solid rgba(61, 122, 110, 0.24)',
        color: '#3D7A6E',
        hover: 'rgba(61, 122, 110, 0.12)',
    },
    quiet: {
        bg: 'rgba(142, 141, 137, 0.04)',
        border: '1px dashed rgba(142, 141, 137, 0.2)',
        color: '#8E8D89',
        hover: 'rgba(142, 141, 137, 0.04)',
    },
    conflict: {
        bg: 'rgba(232, 93, 93, 0.06)',
        border: '1px solid rgba(232, 93, 93, 0.2)',
        color: '#E85D5D',
        hover: 'rgba(232, 93, 93, 0.06)',
    },
};
