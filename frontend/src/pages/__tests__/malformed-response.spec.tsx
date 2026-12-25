/**
 * 路由页面畸形响应稳定渲染测试（Task 2.3 验证点 / Task 6.1.2-d）
 *
 * 场景：后端返回畸形结构（分页包裹丢失 / 列表变对象 / data 字段异常）时，
 * schema-guard 守卫降级为空态，页面渲染不抛错、不白屏：
 *   1. smart-asset 聚类页（12 路由之一）：listClusters 返回对象而非数组
 *   2. customer 线索评分面板（9 异常响应代表）：getLeads data 畸形 + 漏斗 null
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import { App as AntdApp } from 'antd';

// jsdom 环境补丁：antd Table / motion 依赖的浏览器 API
beforeAll(() => {
  if (!globalThis.matchMedia) {
    globalThis.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof matchMedia;
  }
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ── service 层 mock：畸形结构从源头注入 ──
vi.mock('@/services/smart-asset', async (importOriginal) => ({
  // 常量（CLUSTER_TYPE_LABELS 等）从真实模块透传，仅 mock 网络函数
  ...(await importOriginal<typeof import('@/services/smart-asset')>()),
  listClusters: vi.fn(),
  createCluster: vi.fn(),
  listSmartAssets: vi.fn(),
}));
vi.mock('@/services/leads', () => ({
  getLeads: vi.fn(),
  scoreMultiDim: vi.fn(),
  batchScoreMultiDim: vi.fn(),
}));
vi.mock('@/services/conversion', () => ({
  getConversionFunnel: vi.fn(),
}));

import ClustersPage from '@/pages/smart-asset/clusters';
import LeadScoringPanel from '@/pages/customer/components/LeadScoringPanel';
import { listClusters } from '@/services/smart-asset';
import { getLeads } from '@/services/leads';
import { getConversionFunnel } from '@/services/conversion';

describe('smart-asset 聚类页 — 响应畸形时稳定渲染', () => {
  it('listClusters 返回对象（而非数组）→ parseListLike 降级 []，渲染空态不抛错', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(listClusters).mockResolvedValue({ items: [], total: 0 } as never);

    let page: ReturnType<typeof render> | null = null;
    expect(() => {
      page = render(
        <AntdApp>
          <ClustersPage />
        </AntdApp>,
      );
    }).not.toThrow();

    await waitFor(() => {
      // 降级后走 EmptyState 分支（Task 2.3 修复验证点）
      expect(screen.getByText(/暂无聚类/)).toBeInTheDocument();
    });
    expect(warn).toHaveBeenCalled();
    void page;
  });

  it('listClusters 返回 null（网关空响应）→ 同样降级空态', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(listClusters).mockResolvedValue(null as never);

    expect(() => {
      render(
        <AntdApp>
          <ClustersPage />
        </AntdApp>,
      );
    }).not.toThrow();

    await waitFor(() => {
      expect(screen.getByText(/暂无聚类/)).toBeInTheDocument();
    });
  });

  it('正常数组响应 → 渲染聚类卡片', async () => {
    vi.mocked(listClusters).mockResolvedValue([
      {
        id: 'cl-1',
        clusterName: '人物 IP-A',
        clusterType: 'persona',
        assetCount: 3,
      } as never,
    ]);

    render(
      <AntdApp>
        <ClustersPage />
      </AntdApp>,
    );

    await waitFor(() => {
      expect(screen.getByText('人物 IP-A')).toBeInTheDocument();
    });
  });
});

describe('customer 线索评分面板 — 响应畸形时稳定渲染', () => {
  it('getLeads data 畸形（分页结构丢失）+ 漏斗 null → 降级空表与漏斗空态，不抛错', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(getLeads).mockResolvedValue({
      data: { broken: 'not-a-page' },
    } as never);
    vi.mocked(getConversionFunnel).mockResolvedValue({ data: null } as never);

    expect(() => {
      render(
        <AntdApp>
          <LeadScoringPanel />
        </AntdApp>,
      );
    }).not.toThrow();

    await waitFor(() => {
      // parsePageItems 降级后表格以空数据渲染（不崩溃）
      expect(screen.getByText('转化漏斗')).toBeInTheDocument();
      expect(screen.getByText('暂无漏斗数据')).toBeInTheDocument();
    });
  });

  it('getLeads data 为字符串（完全畸形）→ 仍稳定降级', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(getLeads).mockResolvedValue('gateway html error page' as never);
    vi.mocked(getConversionFunnel).mockResolvedValue({ data: null } as never);

    expect(() => {
      render(
        <AntdApp>
          <LeadScoringPanel />
        </AntdApp>,
      );
    }).not.toThrow();

    await waitFor(() => {
      expect(screen.getByText('转化漏斗')).toBeInTheDocument();
    });
  });
});