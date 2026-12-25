import React, { useState, useEffect, useCallback } from 'react';
import { Bell, Clock, Trash2, Zap, CheckCircle, AlertCircle } from 'lucide-react';
import type {
  ScheduleReminderItem,
  ScheduleNotification,
  OptimizedScheduleItem,
  SchedulePriority,
} from './types';
import {
  listReminders,
  deleteReminder,
  getScheduleNotifications,
  completeScheduleNotification,
  optimizeSchedule,
} from '@/services/sprite-assistant';

/**
 * Task 27: 日程提醒面板
 *
 * 设计意图：在助手面板中展示用户提醒列表、到期通知、AI 优化排序。
 *
 * 视觉规范（界面设计规范.md）：
 * - 2.2 纯硬色禁令：优先级使用 #E85D5D/#D4A574/#6FAF9B
 * - 4.5 极简扁平质感：列表项无边框，靠留白与色彩差异区分
 * - 6.2 Spring 动画：cubic-bezier(0.34, 1.56, 0.64, 1)
 * - 7.1 无边框设计
 *
 * 轮询策略：60 秒拉取到期通知，与后端 Cron(每分钟) 对齐
 */
interface ScheduleReminderProps {
  /** 是否可见（由父组件控制） */
  visible: boolean;
}

/** 优先级颜色映射 */
const PRIORITY_COLORS: Record<SchedulePriority, string> = {
  high: '#E85D5D',
  medium: '#D4A574',
  low: '#6FAF9B',
};

/** 优先级标签 */
const PRIORITY_LABELS: Record<SchedulePriority, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

/** 格式化时间显示 */
function formatTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diff = d.getTime() - now.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 0) return '已到期';
  if (minutes < 60) return `${minutes} 分钟后`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时后`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} 天后`;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const ScheduleReminder: React.FC<ScheduleReminderProps> = ({ visible }) => {
  const [reminders, setReminders] = useState<ScheduleReminderItem[]>([]);
  const [notifications, setNotifications] = useState<ScheduleNotification[]>([]);
  const [optimized, setOptimized] = useState<OptimizedScheduleItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 加载提醒列表 */
  const loadReminders = useCallback(async () => {
    try {
      setError(null);
      const res = await listReminders();
      setReminders(res.data || []);
    } catch (e) {
      setError('加载提醒失败');
    }
  }, []);

  /** 加载到期通知 */
  const loadNotifications = useCallback(async () => {
    try {
      const res = await getScheduleNotifications();
      setNotifications(res.data || []);
    } catch {
      // 静默失败，不打扰用户
    }
  }, []);

  /** 初始加载 + 轮询通知 */
  useEffect(() => {
    if (!visible) return;
    void loadReminders();
    void loadNotifications();
    const timer = setInterval(() => void loadNotifications(), 60000);
    return () => clearInterval(timer);
  }, [visible, loadReminders, loadNotifications]);

  /** 删除提醒 */
  const handleDelete = useCallback(async (id: string) => {
    try {
      await deleteReminder(id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
    } catch {
      setError('删除失败');
    }
  }, []);

  /** 标记通知完成 */
  const handleCompleteNotification = useCallback(async (id: string) => {
    try {
      await completeScheduleNotification(id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    } catch {
      // 静默处理
    }
  }, []);

  /** AI 优化排序 */
  const handleOptimize = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await optimizeSchedule();
      setOptimized(res.data || []);
    } catch {
      setError('优化失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  if (!visible) return null;

  return (
    <div className="sprite-schedule-panel" role="region" aria-label="日程提醒">
      {/* 到期通知区 */}
      {notifications.length > 0 && (
        <div className="sprite-schedule-notifications">
          <div className="sprite-schedule-section-title">
            <Bell size={12} strokeWidth={2} style={{ color: '#E85D5D' }} />
            <span>到期提醒（{notifications.length}）</span>
          </div>
          {notifications.map((n) => (
            <div key={n.id} className="sprite-schedule-notification">
              <AlertCircle size={14} strokeWidth={2} style={{ color: PRIORITY_COLORS[n.priority as SchedulePriority] || '#D4A574', flexShrink: 0 }} />
              <div className="sprite-schedule-notification-body">
                <div className="sprite-schedule-notification-title">{n.title}</div>
                {n.description && <div className="sprite-schedule-notification-desc">{n.description}</div>}
              </div>
              <button
                type="button"
                className="sprite-schedule-complete-btn"
                onClick={() => void handleCompleteNotification(n.id)}
                aria-label="标记完成"
                title="标记完成"
              >
                <CheckCircle size={14} strokeWidth={2} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 提醒列表 */}
      <div className="sprite-schedule-list-section">
        <div className="sprite-schedule-section-title">
          <Clock size={12} strokeWidth={2} style={{ color: '#4A6FA5' }} />
          <span>提醒列表（{reminders.length}）</span>
          <button
            type="button"
            className="sprite-schedule-optimize-btn"
            onClick={() => void handleOptimize()}
            disabled={loading || reminders.length === 0}
            title="AI 优化日程排序"
          >
            <Zap size={11} strokeWidth={2} />
            <span>{loading ? '优化中...' : 'AI 排序'}</span>
          </button>
        </div>

        {error && <div className="sprite-schedule-error">{error}</div>}

        {reminders.length === 0 ? (
          <div className="sprite-schedule-empty">暂无提醒，对我说&quot;明天9点提醒我开会&quot;即可创建</div>
        ) : (
          <ul className="sprite-schedule-list">
            {(optimized || reminders.map((r) => ({ reminder: r, order: 0, reason: '' }))).map((item) => {
              const r = item.reminder;
              const color = PRIORITY_COLORS[r.priority];
              return (
                <li key={r.id} className="sprite-schedule-item">
                  <div className="sprite-schedule-item-priority" style={{ background: color }} />
                  <div className="sprite-schedule-item-body">
                    <div className="sprite-schedule-item-header">
                      <span className="sprite-schedule-item-title">{r.title}</span>
                      {optimized && <span className="sprite-schedule-item-order">#{item.order}</span>}
                    </div>
                    {item.reason && <div className="sprite-schedule-item-reason">{item.reason}</div>}
                    <div className="sprite-schedule-item-meta">
                      <span className="sprite-schedule-item-time" style={{ color }}>
                        <Clock size={10} strokeWidth={2} />
                        {formatTime(r.dueAt)}
                      </span>
                      <span className="sprite-schedule-item-priority-label" style={{ color }}>
                        {PRIORITY_LABELS[r.priority]}优先级
                      </span>
                      {r.estimatedMinutes && <span>预估{r.estimatedMinutes}分钟</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="sprite-schedule-delete-btn"
                    onClick={() => void handleDelete(r.id)}
                    aria-label="删除提醒"
                    title="删除"
                  >
                    <Trash2 size={12} strokeWidth={2} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

export default ScheduleReminder;
