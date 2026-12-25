/**
 * Cookie 桥接层管理页 — 共享数据 hooks。
 *
 * 设计意图：
 *   - useCookieBridgeMetrics：概览指标 + 桥接层状态 + Python 子系统健康的一次性拉取与 30s 轮询
 *   - 供主页面（index.tsx）消费，并向概览 Tab 与反爬基础设施 Tab 分发数据
 */
import { useCallback, useEffect, useState } from 'react';
import { App } from 'antd';
import { cookieMetricsApi, type CookieMetrics } from '@/services/cookie-bridge';
import { ensureCookieBridgeMetrics } from '@/utils/schema-guard';
import type { BridgeHealth, BridgeState } from './types';

export interface CookieBridgeMetricsResult {
  metrics: CookieMetrics | null;
  metricsLoading: boolean;
  bridgeState: BridgeState | null;
  bridgeHealth: BridgeHealth | null;
  fetchMetrics: () => Promise<void>;
}

export function useCookieBridgeMetrics(): CookieBridgeMetricsResult {
  const { message } = App.useApp();

  const [metrics, setMetrics] = useState<CookieMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [bridgeState, setBridgeState] = useState<BridgeState | null>(null);
  const [bridgeHealth, setBridgeHealth] = useState<BridgeHealth | null>(null);

  const fetchMetrics = useCallback(async () => {
    setMetricsLoading(true);
    try {
      const [metricsRes, stateRes, healthRes] = await Promise.all([
        cookieMetricsApi.getMetrics(),
        cookieMetricsApi.state(),
        cookieMetricsApi.health().catch(() => null),
      ]);
      // M-03: metrics 嵌套 Record（cookies.byStatus 等）被 Object.keys 直接消费，缺字段即崩溃——补齐关键结构
      setMetrics(ensureCookieBridgeMetrics(metricsRes.data));
      setBridgeState(stateRes.data);
      if (healthRes) setBridgeHealth(healthRes.data);
    } catch (err) {
      message.error('获取 Cookie 桥接层指标失败');
    } finally {
      setMetricsLoading(false);
    }
  }, [message]);

  useEffect(() => {
    fetchMetrics();
    // 每 30 秒自动刷新概览
    const timer = setInterval(fetchMetrics, 30 * 1000);
    return () => clearInterval(timer);
  }, [fetchMetrics]);

  return { metrics, metricsLoading, bridgeState, bridgeHealth, fetchMetrics };
}
