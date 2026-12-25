// @ts-ignore — Umi Max d.ts 未静态导出 useModel，运行时由 Umi 注入
// （项目既有惯例，同 layouts/components/HeaderBar.tsx；.umi/exports.ts 实际导出 useModel）
import { useModel } from '@umijs/max';
import { useMemo } from 'react';
import type { CapabilityFlag, CapabilitiesData } from '@/services/capabilities';

/**
 * useCapabilities — 读取平台能力注册表（Task 2.1）。
 *
 * 数据流（避免重复请求）：
 *   1. app.tsx getInitialState 在认证成功后拉取一次 /capabilities，
 *      失败静默降级为 null（能力表不可用不阻塞登录流程）
 *   2. 组件层通过本 Hook 从 initialState.capabilities 读取，不再各自发请求
 *
 * 防御性默认：
 *   capabilities 为 null/undefined（未加载或接口失败）时不禁用任何入口 ——
 *   能力表缺失仅影响 gating 展示层，后端权限/实现校验不受影响。
 *
 * 信息时效：截至 2026-08-14
 */

export function useCapabilities(): CapabilitiesData | null {
  const { initialState } = useModel('@@initialState');
  return (initialState as { capabilities?: CapabilitiesData | null } | undefined)
    ?.capabilities ?? null;
}

/** 读取平台维度能力（如 wechat_channel 的 oauth） */
export function usePlatformCapability(
  platform: string,
  capability: string,
): CapabilityFlag | undefined {
  const capabilities = useCapabilities();
  return useMemo(
    () => capabilities?.platforms?.[platform]?.[capability],
    [capabilities, platform, capability],
  );
}

/** 读取 AI 供商维度能力（如 volcengine 的 balance） */
export function useAiProviderCapability(
  provider: string,
  capability: string,
): CapabilityFlag | undefined {
  const capabilities = useCapabilities();
  return useMemo(
    () => capabilities?.ai_providers?.[provider]?.[capability],
    [capabilities, provider, capability],
  );
}

/** 读取 Python 桥接维度能力（如 qr_login） */
export function usePythonBridgeCapability(name: string): CapabilityFlag | undefined {
  const capabilities = useCapabilities();
  return useMemo(
    () => capabilities?.python_bridge?.[name],
    [capabilities, name],
  );
}

/**
 * 判断能力是否应禁用入口。
 * 仅当能力表已加载且显式声明 available=false 时禁用。
 */
export function isCapabilityDisabled(flag: CapabilityFlag | undefined | null): boolean {
  return Boolean(flag && !flag.available);
}
