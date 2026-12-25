/**
 * 模型故障切换服务
 *
 * 设计意图：
 *   在内存中追踪每个 Provider 的健康状态和失败次数。
 *   当失败次数达到阈值时，将 Provider 标记为"熔断"状态，
 *   在冷却期内拒绝该 Provider 的调用请求。
 *
 *   熔断器状态机：
 *     closed → (失败次数 ≥ 阈值) → open → (冷却期结束) → half-open → (成功) → closed
 *                                                  → (失败) → open
 *
 *   注意：本服务仅维护熔断状态，不执行实际调用。
 *   调用方应在调用前检查 isProviderAvailable，调用后 recordSuccess/recordFailure。
 *
 * 信息时效：截至 2026-07-15
 */
import { Injectable, Logger } from '@nestjs/common';

/** 熔断器状态 */
export type CircuitState = 'closed' | 'open' | 'half-open';

/** Provider 健康状态 */
export interface ProviderHealth {
  providerKey: string;
  state: CircuitState;
  failureCount: number;
  successCount: number;
  lastFailureAt: Date | null;
  lastSuccessAt: Date | null;
  cooldownEndsAt: Date | null;
}

/** 故障切换配置 */
export interface FailoverConfig {
  enabled: boolean;
  failureThreshold: number;
  cooldownPeriod: number;
}

/** 默认配置 */
interface DefaultConfig {
  failureThreshold: number;
  cooldownPeriod: number;
  successThreshold: number;
}

@Injectable()
export class ModelFailoverService {
  private readonly logger = new Logger(ModelFailoverService.name);
  private readonly healthMap = new Map<string, ProviderHealth>();
  private readonly configMap = new Map<string, FailoverConfig>();
  private readonly defaultConfig: DefaultConfig = {
    failureThreshold: 5,
    cooldownPeriod: 60000,
    successThreshold: 2,
  };

  /** 记录调用失败 */
  recordFailure(providerKey: string): void {
    const health = this.getOrCreateHealth(providerKey);
    health.failureCount += 1;
    health.lastFailureAt = new Date();

    const config = this.getConfig(providerKey);
    if (health.failureCount >= config.failureThreshold) {
      health.state = 'open';
      health.cooldownEndsAt = new Date(Date.now() + config.cooldownPeriod);
      this.logger.warn(
        `Provider ${providerKey} 熔断（失败${health.failureCount}次 ≥ 阈值${config.failureThreshold}）`,
      );
    }
  }

  /** 记录调用成功 */
  recordSuccess(providerKey: string): void {
    const health = this.getOrCreateHealth(providerKey);
    health.successCount += 1;
    health.lastSuccessAt = new Date();

    if (health.state === 'half-open') {
      // half-open 状态下成功：恢复为 closed
      health.state = 'closed';
      health.failureCount = 0;
      this.logger.log(`Provider ${providerKey} 熔断恢复（half-open → closed）`);
    } else if (health.state === 'closed') {
      // closed 状态下成功：重置失败计数
      health.failureCount = 0;
    }
  }

  /** 检查 Provider 是否可用（未熔断或冷却期已过） */
  isProviderAvailable(providerKey: string): boolean {
    const health = this.healthMap.get(providerKey);
    if (!health) return true;

    const config = this.getConfig(providerKey);
    if (!config.enabled) return true;

    if (health.state === 'open') {
      // 检查冷却期是否已过
      if (health.cooldownEndsAt && Date.now() > health.cooldownEndsAt.getTime()) {
        health.state = 'half-open';
        this.logger.log(`Provider ${providerKey} 进入半开状态（half-open）`);
        return true;
      }
      return false;
    }
    return true;
  }

  /** 获取指定 Provider 的健康状态 */
  getProviderHealth(providerKey: string): ProviderHealth {
    return this.getOrCreateHealth(providerKey);
  }

  /** 获取所有 Provider 的健康状态 */
  getAllHealth(): ProviderHealth[] {
    return Array.from(this.healthMap.values());
  }

  /** 更新故障切换配置 */
  updateConfig(providerKey: string, config: Partial<FailoverConfig>): void {
    const existing = this.configMap.get(providerKey) || {
      enabled: true,
      failureThreshold: this.defaultConfig.failureThreshold,
      cooldownPeriod: this.defaultConfig.cooldownPeriod,
    };
    this.configMap.set(providerKey, { ...existing, ...config });
    this.logger.log(`Provider ${providerKey} 故障切换配置已更新: ${JSON.stringify(config)}`);
  }

  /** 获取故障切换配置 */
  getConfig(providerKey: string): FailoverConfig {
    return this.configMap.get(providerKey) || {
      enabled: true,
      failureThreshold: this.defaultConfig.failureThreshold,
      cooldownPeriod: this.defaultConfig.cooldownPeriod,
    };
  }

  /** 重置 Provider 状态（手动恢复） */
  resetProvider(providerKey: string): void {
    const health = this.healthMap.get(providerKey);
    if (health) {
      health.state = 'closed';
      health.failureCount = 0;
      health.cooldownEndsAt = null;
      this.logger.log(`Provider ${providerKey} 状态已手动重置`);
    }
  }

  /** 获取或创建健康状态 */
  private getOrCreateHealth(providerKey: string): ProviderHealth {
    let health = this.healthMap.get(providerKey);
    if (!health) {
      health = {
        providerKey,
        state: 'closed',
        failureCount: 0,
        successCount: 0,
        lastFailureAt: null,
        lastSuccessAt: null,
        cooldownEndsAt: null,
      };
      this.healthMap.set(providerKey, health);
    }
    return health;
  }
}
