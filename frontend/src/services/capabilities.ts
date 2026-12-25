import { get } from './api';
import type { ApiResponse } from '@/types/api';

/**
 * 平台能力注册表 — 前端类型与服务（Task 2.1）。
 *
 * 设计意图：
 *   与后端 backend/src/modules/capabilities/capabilities.constants.ts 的
 *   CAPABILITY_REGISTRY 结构逐字段对齐（跨文件一致性：字段名/类型一致）。
 *   前端启动时经 getInitialState 拉取一次，组件层依据能力表对
 *   available=false 的入口禁用并标注"该能力暂未开放（原因）"，
 *   替代点击后 501/异常的体验（spec deep-harden-fallback-matrix H-09）。
 *
 * 信息时效：截至 2026-08-14（与后端注册表版本 2026-08-14.1 对齐）
 */

/** 不可用原因码（与后端语义一致） */
export type CapabilityUnavailableReason = 'NotImplemented' | 'PendingIntegration';

/** 单项能力声明 */
export interface CapabilityFlag {
  /** 能力是否可用 */
  available: boolean;
  /** 不可用原因码（available=false 时必有） */
  reason?: CapabilityUnavailableReason;
  /** 人类可读的能力说明 */
  description?: string;
  /** 代码依据（后端 文件:行号） */
  evidence?: string;
}

/** 平台能力维度（oauth/publish 等键因平台而异，此处宽索引 + 已知键注释） */
export type PlatformCapabilities = Record<string, CapabilityFlag | undefined>;

/** AI 供应商能力维度 */
export type AiProviderCapabilities = Record<string, CapabilityFlag | undefined>;

/** Python 子系统桥接能力维度 */
export type PythonBridgeCapabilities = Record<string, CapabilityFlag | undefined>;

/** GET /api/capabilities 响应载荷（ApiResponse.data） */
export interface CapabilitiesData {
  /** 注册表版本 */
  version: string;
  /** 聚合时间（ISO 8601） */
  generatedAt: string;
  platforms: Record<string, PlatformCapabilities>;
  ai_providers: Record<string, AiProviderCapabilities>;
  python_bridge: PythonBridgeCapabilities;
}

/**
 * 查询平台能力注册表。
 * 走项目统一请求层（services/api.ts 的 get 封装，自动携带 httpOnly cookie）。
 */
export function getCapabilities(): Promise<ApiResponse<CapabilitiesData>> {
  return get<CapabilitiesData>('/capabilities');
}

/**
 * 生成统一禁用态文案："该能力暂未开放（原因）"。
 *
 * 规则（spec Task 2.1）：
 *   - 能力不可用 → "该能力暂未开放（{description 或 reason}）"
 *   - 能力可用或未加载（undefined）→ 返回 null（调用方保持入口可点击）
 */
export function unavailableText(flag: CapabilityFlag | undefined | null): string | null {
  if (!flag || flag.available) return null;
  return `该能力暂未开放（${flag.description || flag.reason || '暂未实现'}）`;
}
