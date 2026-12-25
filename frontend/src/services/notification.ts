import { get, post } from './api';

export interface Notification {
  id: string;
  type: string;
  title?: string;
  body?: string;
  isRead: boolean;
  data?: Record<string, unknown>;
  createdAt: string;
}

export function getNotifications(params?: { isRead?: boolean; page?: number; pageSize?: number }) {
  return get<{ items: Notification[]; total: number }>('/notifications', { params });
}

/** 未读通知数（用于侧边栏徽章） */
export function getUnreadNotificationCount() {
  return get<{ count: number }>('/notifications/unread-count');
}

export function markAsRead(id: string) {
  return post<void>(`/notifications/${id}/read`);
}

export function markAllAsRead() {
  return post<void>('/notifications/read-all');
}
