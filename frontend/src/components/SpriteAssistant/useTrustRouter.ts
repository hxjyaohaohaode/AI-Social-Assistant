import { useCallback } from 'react';
import type { CapabilityItem, TrustLevel } from './types';
import type { TrustConfig } from './useTrustConfig';

/** 信任路由回调集合：三个等级分别对应不同的处理流程 */
export interface TrustRouterOptions {
  /** 完全信任：直接执行（查询类） */
  onFullTrust: (capability: CapabilityItem) => void | Promise<void>;
  /** 部分信任：展示执行计划待确认（创建/分析类） */
  onPartialTrust: (capability: CapabilityItem) => void;
  /** 每次确认：展示完整操作详情待确认（操作类） */
  onAlwaysConfirm: (capability: CapabilityItem) => void;
}

/**
 * 任务22：信任等级路由 Hook
 *
 * 设计意图：
 * - 接收用户自定义的信任配置（来自 useTrustConfig）
 * - 根据能力项的 category 查询对应信任等级
 * - 将能力路由到对应处理流程（直接执行 / 待确认 / 每次确认）
 *
 * 与 useChatEngine 解耦：路由器只负责"分发"，不负责"执行细节"，
 * 执行细节由 useChatEngine 通过 options 注入。
 */
export const useTrustRouter = (config: TrustConfig, options: TrustRouterOptions) => {
  const route = useCallback(
    (capability: CapabilityItem): void => {
      const trust: TrustLevel = config[capability.category];
      if (trust === 'full') {
        void options.onFullTrust(capability);
        return;
      }
      if (trust === 'partial') {
        options.onPartialTrust(capability);
        return;
      }
      options.onAlwaysConfirm(capability);
    },
    [config, options],
  );

  /** 查询某个能力项当前对应的信任等级（供 UI 展示） */
  const getTrustLevel = useCallback(
    (capability: CapabilityItem): TrustLevel => config[capability.category],
    [config],
  );

  return { route, getTrustLevel };
};
