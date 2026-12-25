/**
 * useSidebarBadges —— 侧边栏徽章实时数据 Hook
 *
 * 设计意图：
 * 1. 遍历 menuData 中所有带 badgeType 的菜单项，调用对应后端 API 获取实时计数/进度
 * 2. 将返回数据统一构造为 SidebarBadge 结构，以 path 为 key 输出映射表
 * 3. 每 30 秒自动刷新一次（任务清单要求）
 * 4. 每个 API 独立 catch：单个徽章获取失败仅丢弃该徽章，不影响其他徽章与侧边栏功能
 * 5. loading 期间不渲染任何动态徽章（返回空映射），避免闪烁
 *
 * 数据来源映射（badgeType → API）：
 * - leads-unread       → GET /leads/unread-count          → { count, tone: 'error' }
 * - matrix-status      → GET /matrix/accounts/status      → { count: abnormalCount, tone: 'warning' }
 * - review-pending     → GET /review/pending-count        → { count, tone: 'warning' }
 * - follow-up-stats    → GET /followup/statistics         → { progress: `${converted}/${total}`, tone: 'info' }
 * - notification-unread → GET /notifications/unread-count  → { count, tone: 'error' }
 *
 * 变更说明：原 /follow-up/stats 接口随 follow-up 模块合并到 customer-followup，
 *   现改用 customer-followup 的 /followup/statistics 接口，
 *   进度文本由 "completed/total" 调整为 "converted/total"（已转化客户数/总客户数）。
 *
 * 信息时效：截至 2026-07-18
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { sidebarMenuGroups } from '../menuData';
import type { SidebarBadge, BadgeType } from '../types';
import { getUnreadLeadsCount } from '@/services/leads';
import { getAccountStatus } from '@/services/matrix';
import { getPendingReviewCount } from '@/services/review';
import { getFollowupStatistics } from '@/services/customer-followup';
import { getUnreadNotificationCount } from '@/services/notification';

/** 自动刷新间隔（毫秒） */
const REFRESH_INTERVAL_MS = 30_000;

/** Hook 返回值 */
export interface UseSidebarBadgesResult {
  /** path → SidebarBadge 映射；loading 或获取失败时该项不出现 */
  badges: Record<string, SidebarBadge>;
  /** 是否正在首次加载 */
  loading: boolean;
  /** 手动触发刷新 */
  refresh: () => void;
}

/**
 * 根据 badgeType 调用对应 API，返回构造好的 SidebarBadge；失败返回 null
 * 每个分支独立 try-catch，确保单个 API 失败不波及其他徽章。
 */
const fetchBadgeByType = async (type: BadgeType): Promise<SidebarBadge | null> => {
  try {
    switch (type) {
      case 'leads-unread': {
        const res = await getUnreadLeadsCount();
        return { count: res.data.count, tone: 'error' };
      }
      case 'matrix-status': {
        const res = await getAccountStatus();
        return { count: res.data.abnormalCount, tone: 'warning' };
      }
      case 'review-pending': {
        const res = await getPendingReviewCount();
        return { count: res.data.count, tone: 'warning' };
      }
      case 'follow-up-stats': {
        const res = await getFollowupStatistics();
        const { converted, total } = res.data;
        // total 为 0 时无客户，不显示进度徽章
        if (total === 0) return null;
        return { progress: `${converted}/${total}`, tone: 'info' };
      }
      case 'notification-unread': {
        const res = await getUnreadNotificationCount();
        return { count: res.data.count, tone: 'error' };
      }
      default:
        return null;
    }
  } catch {
    // 静默失败：徽章不显示，不弹 message（任务要求：徽章失败不影响其他功能）
    return null;
  }
};

/** 收集所有需要动态徽章的菜单项：{ path, badgeType } */
const collectBadgeItems = (): Array<{ path: string; badgeType: BadgeType }> => {
  const items: Array<{ path: string; badgeType: BadgeType }> = [];
  for (const group of sidebarMenuGroups) {
    for (const item of group.items) {
      if (item.badgeType) {
        items.push({ path: item.path, badgeType: item.badgeType });
      }
    }
  }
  return items;
};

const useSidebarBadges = (): UseSidebarBadgesResult => {
  const [badges, setBadges] = useState<Record<string, SidebarBadge>>({});
  const [loading, setLoading] = useState(true);
  // 防止卸载后 setState 与并发刷新
  const isMountedRef = useRef(true);
  const timerRef = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    const items = collectBadgeItems();
    // 并发获取所有徽章数据，单个失败不影响其他
    const results = await Promise.all(
      items.map(async ({ path, badgeType }) => {
        const badge = await fetchBadgeByType(badgeType);
        return { path, badge };
      }),
    );

    if (!isMountedRef.current) return;

    const next: Record<string, SidebarBadge> = {};
    for (const { path, badge } of results) {
      if (badge) {
        next[path] = badge;
      }
    }
    setBadges(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    // 首次加载
    refresh();

    // 30 秒轮询
    timerRef.current = window.setInterval(() => {
      refresh();
    }, REFRESH_INTERVAL_MS);

    return () => {
      isMountedRef.current = false;
      if (timerRef.current !== undefined) {
        window.clearInterval(timerRef.current);
      }
    };
  }, [refresh]);

  return { badges, loading, refresh };
};

export default useSidebarBadges;
