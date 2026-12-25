import { useState, useCallback, useEffect } from 'react';
import { STORAGE_KEYS, DEFAULT_TRUST_CONFIG, safeReadJSON, safeWriteJSON } from './constants';
import type { CapabilityCategory, TrustLevel } from './types';

/** 信任配置类型：每个能力类别对应一个信任等级 */
export type TrustConfig = Record<CapabilityCategory, TrustLevel>;

/** 跨组件同步事件名：设置页更新后，助手实例监听此事件刷新本地缓存 */
const TRUST_CONFIG_CHANGE_EVENT = 'sprite-trust-config-change';

/**
 * 校验并归一化从 localStorage 读取的配置对象。
 * 任何缺失或非法字段都会回退到默认值，确保运行时配置始终完整可用。
 */
function normalizeConfig(raw: unknown): TrustConfig {
  const result: TrustConfig = { ...DEFAULT_TRUST_CONFIG };
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    (Object.keys(DEFAULT_TRUST_CONFIG) as CapabilityCategory[]).forEach((cat) => {
      const v = obj[cat];
      if (v === 'full' || v === 'partial' || v === 'always') {
        result[cat] = v;
      }
    });
  }
  return result;
}

/**
 * 任务22：信任等级配置 Hook
 *
 * 设计意图：
 * - 从 localStorage 读取用户自定义的信任等级配置（key: sprite-trust-config）
 * - 缺失或非法时回退到 DEFAULT_TRUST_CONFIG
 * - 暴露 updateTrust 方法，写入后同步到 localStorage 并广播自定义事件
 * - 监听跨组件变更事件 + storage 事件，确保设置页与助手实时同步
 * - 设置页 /settings/trust-config 与助手运行时共用此 Hook
 */
export const useTrustConfig = () => {
  const [config, setConfig] = useState<TrustConfig>(() =>
    normalizeConfig(safeReadJSON<unknown>(STORAGE_KEYS.trustConfig, DEFAULT_TRUST_CONFIG)),
  );

  // 监听跨组件变更：同标签页通过自定义事件，跨标签页通过 storage 事件
  useEffect(() => {
    const handleCustomChange = () => {
      setConfig(normalizeConfig(safeReadJSON<unknown>(STORAGE_KEYS.trustConfig, DEFAULT_TRUST_CONFIG)));
    };
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === STORAGE_KEYS.trustConfig) {
        setConfig(normalizeConfig(safeReadJSON<unknown>(STORAGE_KEYS.trustConfig, DEFAULT_TRUST_CONFIG)));
      }
    };
    window.addEventListener(TRUST_CONFIG_CHANGE_EVENT, handleCustomChange);
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener(TRUST_CONFIG_CHANGE_EVENT, handleCustomChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const updateTrust = useCallback((category: CapabilityCategory, level: TrustLevel) => {
    setConfig((prev) => {
      const next: TrustConfig = { ...prev, [category]: level };
      safeWriteJSON(STORAGE_KEYS.trustConfig, next);
      // 广播自定义事件，通知其他使用 useTrustConfig 的组件刷新
      window.dispatchEvent(new CustomEvent(TRUST_CONFIG_CHANGE_EVENT));
      return next;
    });
  }, []);

  const resetTrust = useCallback(() => {
    setConfig({ ...DEFAULT_TRUST_CONFIG });
    safeWriteJSON(STORAGE_KEYS.trustConfig, DEFAULT_TRUST_CONFIG);
    window.dispatchEvent(new CustomEvent(TRUST_CONFIG_CHANGE_EVENT));
  }, []);

  /** 查询单个类别的信任等级 */
  const getTrust = useCallback((category: CapabilityCategory): TrustLevel => config[category], [config]);

  return { config, updateTrust, resetTrust, getTrust };
};
