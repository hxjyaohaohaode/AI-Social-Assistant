import React from 'react';
import { Skeleton } from 'antd';
import { Radar } from '@/components/bits/Radar';
import type { PlatformAccount, Platform } from '@/types/account';
import './HealthRadarPanel.less';

/**
 * 账号健康雷达区块（监控页视觉重构）
 *
 * 设计意图：
 *   - bits/Radar（WebGL，移动端/上下文失败自动降级 SVG）仅作氛围视觉锚点，
 *     不表达任何数据维度；真实数据以右侧"平台 × 平均健康分"条目呈现，
 *     并以文案显式声明，杜绝"假装雷达在表达数据"。
 *   - 4.5 亚克力质感：雷达底衬冷灰白分区，环光从背景中透出。
 *   - 健康分色阶：≥80 青绿 / 60-79 靛青 / 40-59 琥珀 / <40 珊瑚（功能色浅档）。
 */

const PLATFORM_LABELS: Record<Platform, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

const healthColor = (score: number): string => {
  if (score >= 80) return 'var(--color-success, #6faf9b)';
  if (score >= 60) return 'var(--color-info, #5b7db1)';
  if (score >= 40) return 'var(--color-warning, #d4a574)';
  return 'var(--color-error, #e85d5d)';
};

interface HealthRadarPanelProps {
  loading: boolean;
  accounts: PlatformAccount[];
}

const HealthRadarPanel: React.FC<HealthRadarPanelProps> = ({ loading, accounts }) => {
  const rows = (Object.keys(PLATFORM_LABELS) as Platform[])
    .map((platform) => {
      const list = accounts.filter((a) => a.platform === platform);
      const avg = list.length
        ? Math.round(list.reduce((sum, a) => sum + (a.healthScore || 0), 0) / list.length)
        : 0;
      return { platform, count: list.length, avg };
    })
    .filter((r) => r.count > 0);

  return (
    <section className="health-radar-panel" aria-label="账号健康雷达">
      <div className="health-radar-panel__visual" aria-hidden="true">
        {/* 装饰性扫描动效：WebGL 失败自动降级静态 SVG（组件内置） */}
        <Radar
          color="#4A6FA5"
          brightness={0.5}
          ringCount={6}
          spokeCount={8}
          speed={0.8}
          falloff={2.4}
        />
      </div>
      <div className="health-radar-panel__body">
        <span className="health-radar-panel__title">账号健康雷达</span>
        <span className="health-radar-panel__hint">扫描动效仅为氛围背景，健康数据以下列条目为准</span>
        {loading ? (
          <Skeleton active title={false} paragraph={{ rows: 3 }} />
        ) : rows.length === 0 ? (
          <span className="health-radar-panel__hint">暂无账号数据</span>
        ) : (
          <div className="health-radar-panel__rows">
            {rows.map((r) => (
              <div key={r.platform} className="health-radar-row">
                <span className="health-radar-row-name">
                  {PLATFORM_LABELS[r.platform]} · {r.count}
                </span>
                <div className="health-radar-row-track">
                  <div
                    className="health-radar-row-fill"
                    style={{ width: `${Math.min(100, Math.max(2, r.avg))}%`, background: healthColor(r.avg) }}
                  />
                </div>
                <span className="health-radar-row-score" style={{ color: healthColor(r.avg) }}>
                  {r.avg}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default HealthRadarPanel;
