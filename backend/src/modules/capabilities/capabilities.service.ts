import { Injectable } from '@nestjs/common';
import {
  CAPABILITY_REGISTRY,
  CAPABILITY_REGISTRY_VERSION,
  CapabilityRegistry,
} from './capabilities.constants';

/** GET /api/capabilities 响应载荷 */
export interface CapabilitiesResponse {
  /** 注册表版本（能力声明变化时递增） */
  version: string;
  /** 聚合时间（ISO 8601） */
  generatedAt: string;
  platforms: CapabilityRegistry['platforms'];
  ai_providers: CapabilityRegistry['ai_providers'];
  python_bridge: CapabilityRegistry['python_bridge'];
}

/**
 * CapabilitiesService — 平台能力注册表聚合服务。
 *
 * 设计意图：
 *   1. 单一事实源：静态注册表 CAPABILITY_REGISTRY 集中声明各平台/供应商能力，
 *      每条 available=false 均携带 reason + evidence（文件:行号），可审计、可回归。
 *   2. 防篡改：每次调用返回结构化深拷贝，调用方修改返回值不会污染注册表常量。
 *   3. 前端依此在渲染层禁用/标注未实现入口，替代"点击后 501"的体验（spec H-09）。
 *
 * 信息时效：截至 2026-08-14
 */
@Injectable()
export class CapabilitiesService {
  /**
   * 聚合能力注册表并返回响应载荷。
   *
   * generatedAt 每次调用刷新：静态注册表本身不随运行时变化，
   * 但时间戳可帮助前端区分"注册表更新"与"缓存陈旧"。
   */
  getCapabilities(): CapabilitiesResponse {
    return {
      version: CAPABILITY_REGISTRY_VERSION,
      generatedAt: new Date().toISOString(),
      platforms: this.deepClone(CAPABILITY_REGISTRY.platforms),
      ai_providers: this.deepClone(CAPABILITY_REGISTRY.ai_providers),
      python_bridge: this.deepClone(CAPABILITY_REGISTRY.python_bridge),
    };
  }

  /** 深拷贝：JSON 往返足够（注册表为纯数据，无 Date/Map/循环引用） */
  private deepClone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}
