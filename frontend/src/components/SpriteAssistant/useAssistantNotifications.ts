import { useState, useEffect, useCallback, useRef } from 'react';
import {
    STORAGE_KEYS,
    safeReadJSON,
    safeWriteJSON,
} from './constants';
import type { AssistantNotification, ScheduleReminder } from './types';

/**
 * 任务14 + 任务19：主动推送异常 + 智能提醒日程
 *
 * 设计意图：
 * - 任务14：维护异常通知列表，提供 push 方法供外部触发
 *   （账号离线/任务失败/数据异常下降/配额即将用尽）
 * - 任务19：解析自然语言中的时间+任务，创建提醒；
 *   定时轮询到达触发时间的提醒，调用 onFire 回调
 *
 * 数据持久化：localStorage，避免刷新丢失
 */

/** 解析中文时间表达为时间戳
 * 支持：明天9点 / 后天14:30 / 今天下午3点 / N分钟后 / N小时后
 * 简化实现：覆盖常见模式，无法解析返回 null
 */
function parseScheduleTime(text: string, now: number): number | null {
    const date = new Date(now);
    // N分钟后
    let m = text.match(/(\d+)\s*分钟后/);
    if (m) return now + parseInt(m[1], 10) * 60 * 1000;
    // N小时后
    m = text.match(/(\d+)\s*小时后/);
    if (m) return now + parseInt(m[1], 10) * 3600 * 1000;
    // 明天 N点
    m = text.match(/明天\s*(\d{1,2})\s*[点时]/);
    if (m) {
        date.setDate(date.getDate() + 1);
        date.setHours(parseInt(m[1], 10), 0, 0, 0);
        return date.getTime();
    }
    // 后天 N点
    m = text.match(/后天\s*(\d{1,2})\s*[点时]/);
    if (m) {
        date.setDate(date.getDate() + 2);
        date.setHours(parseInt(m[1], 10), 0, 0, 0);
        return date.getTime();
    }
    // 今天 N点
    m = text.match(/今天\s*(\d{1,2})\s*[点时]/);
    if (m) {
        date.setHours(parseInt(m[1], 10), 0, 0, 0);
        return date.getTime();
    }
    return null;
}

/** 提取提醒内容（去除时间表达后剩余文本） */
function extractContent(text: string): string {
    return text
        .replace(/(明天|后天|今天)?\s*\d{1,2}\s*[点时](\s*\d{1,2}\s*分?)?/g, '')
        .replace(/\d+\s*(分钟|小时)后/g, '')
        .replace(/提醒我/g, '')
        .trim();
}

interface UseAssistantNotificationsOptions {
    /** 提醒触发时的回调（用于弹入消息流） */
    onScheduleFire?: (reminder: ScheduleReminder) => void;
}

export const useAssistantNotifications = (
    options: UseAssistantNotificationsOptions = {},
) => {
    const [notifications, setNotifications] = useState<AssistantNotification[]>([]);
    const [schedules, setSchedules] = useState<ScheduleReminder[]>(() =>
        safeReadJSON<ScheduleReminder[]>(STORAGE_KEYS.schedules, []),
    );
    const onScheduleFireRef = useRef(options.onScheduleFire);
    onScheduleFireRef.current = options.onScheduleFire;

    // 任务14：推送异常通知
    const pushNotification = useCallback((n: Omit<AssistantNotification, 'id' | 'timestamp'>): void => {
        const full: AssistantNotification = {
            ...n,
            id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            timestamp: Date.now(),
        };
        setNotifications((prev) => [...prev, full]);
    }, []);

    // 任务14：清除通知
    const clearNotification = useCallback((id: string): void => {
        setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, []);

    // 任务19：从自然语言创建提醒
    const createScheduleFromText = useCallback((text: string): boolean => {
        const now = Date.now();
        const triggerAt = parseScheduleTime(text, now);
        if (!triggerAt) return false;
        const content = extractContent(text);
        if (!content) return false;
        const reminder: ScheduleReminder = {
            id: now.toString(36) + Math.random().toString(36).slice(2, 6),
            triggerAt,
            content,
            rawCommand: text,
            fired: false,
        };
        const next = [...schedules, reminder];
        setSchedules(next);
        safeWriteJSON(STORAGE_KEYS.schedules, next);
        return true;
    }, [schedules]);

    // 任务19：定时轮询提醒
    useEffect(() => {
        const timer = setInterval(() => {
            const now = Date.now();
            const pending = schedules.filter((s) => !s.fired && s.triggerAt <= now);
            if (pending.length === 0) return;
            pending.forEach((r) => {
                onScheduleFireRef.current?.(r);
            });
            const next = schedules.map((s) =>
                s.triggerAt <= now && !s.fired ? { ...s, fired: true } : s,
            );
            setSchedules(next);
            safeWriteJSON(STORAGE_KEYS.schedules, next);
        }, 30000); // 30 秒轮询
        return () => clearInterval(timer);
    }, [schedules]);

    // 任务19：移除已提醒的日程
    const removeSchedule = useCallback((id: string): void => {
        const next = schedules.filter((s) => s.id !== id);
        setSchedules(next);
        safeWriteJSON(STORAGE_KEYS.schedules, next);
    }, [schedules]);

    return {
        notifications,
        schedules,
        pushNotification,
        clearNotification,
        createScheduleFromText,
        removeSchedule,
    };
};
