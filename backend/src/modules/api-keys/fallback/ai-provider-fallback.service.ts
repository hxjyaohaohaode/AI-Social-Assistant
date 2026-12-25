/**
 * AiProviderFallbackService — AI 供应商兜底链（deep-harden-fallback-matrix Wave 4 / Task 3.3）
 *
 * 三层能力（消费 FallbackMatrixService 骨架，不改骨架）：
 *   1. 同供应商多 Key 轮换：primary_key 通道用主 Key，backup_key 通道依序用备 Key；
 *      401/403/429（auth_failed/rate_limited）自动切下一 Key，失败 Key 打 Redis
 *      冷却标记（AiProviderKeyStateStore，TTL 按类别），冷却期内跳过——对
 *      ApiKeyEntity 零侵入（无需迁移），多实例共享冷却状态。
 *   2. 跨供应商降级：按能力链注册表（ai-provider-fallback.types.ts）声明，
 *      cross_provider 通道切降级供应商（含其 Key 轮换）；能力不匹配/执行器未接入
 *      时明确失败，禁止静默换模型。
 *   3. 幂等保护：生成类（image/video）请求携带 requestId 时 Redis SETNX 短窗口
 *      去重（AiProviderKeyStateStore），防 Key 轮换重试与客户端重复提交造成重复
 *      计费/重复生成；chat 流式调用的重试边界（仅未产出任何 chunk 前）由调用方
 *      executor 保证（executor 只负责打开流，不产出 chunk）。
 *
 * 安全约束：Key 明文仅在 decryptKey 瞬时解密传给 executor；本服务产生的
 * 日志/事件/reason 只含 provider、keyId（DB 主键/env 虚拟 ID）、失败类别、状态码，
 * 严禁 Key 明文/密文/供应商原始响应体。
 *
 * 降级取舍（诚实声明）：幂等与冷却均依赖 Redis 且 fail-open（主链路可用性优先），
 * 详见 ai-provider-key-state.store.ts 头注释；env 回退 Key 不参与冷却过滤
 * （最后防线），但失败同样写冷却标记供监控排查。
 *
 * 信息时效：截至 2026-08-14
 */
import {
  Injectable,
  InternalServerErrorException,
  ConflictException,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FallbackMatrixService,
  FallbackOutcome,
} from '../../../common/fallback/fallback-matrix.service';
import {
  FallbackLayer,
  FallbackExecutionContext,
} from '../../../common/fallback/fallback-strategy.types';
import { ApiKeysService } from '../api-keys.service';
import { ApiKeyEntity } from '../entities/api-key.entity';
import { AiProviderKeyStateStore } from './ai-provider-key-state.store';
import {
  AiCapability,
  AiKeyContext,
  AiKeyFailureCategory,
  AiProviderExecutionRequest,
  AI_PROVIDER_CAPABILITY_CHAINS,
  PROVIDER_ENV_FALLBACK,
  envKeyId,
} from './ai-provider-fallback.types';

@Injectable()
export class AiProviderFallbackService {
  private readonly logger = new Logger(AiProviderFallbackService.name);

  constructor(
    private readonly fallbackMatrix: FallbackMatrixService,
    @Inject(forwardRef(() => ApiKeysService))
    private readonly apiKeysService: ApiKeysService,
    private readonly configService: ConfigService,
    private readonly keyState: AiProviderKeyStateStore,
  ) {}

  /** 模块初始化时注册 AI_PROVIDER 层声明式策略（禁止隐式策略散落） */
  onModuleInit(): void {
    this.fallbackMatrix.registerLayer({
      layer: FallbackLayer.AI_PROVIDER,
      primary: {
        channel: 'primary_key',
        executor: 'AiProviderFallbackService',
        degradeCondition: '主供应商首选 Key 鉴权失败(401/403)或限流(429)',
      },
      fallbacks: [
        {
          channel: 'backup_key',
          executor: 'AiProviderFallbackService',
          degradeCondition: '主 Key 失败，同供应商其余活跃 Key 依序接管',
        },
        {
          channel: 'cross_provider',
          executor: 'AiProviderFallbackService',
          degradeCondition: '同供应商全部 Key 失败，按能力链切换降级供应商',
        },
        {
          channel: 'explicit_failure',
          executor: 'AiProviderFallbackService',
          degradeCondition: '全链失败，返回明确失败态（无具备该能力的可用供应商）',
        },
      ],
      policy: {
        failureThreshold: 3,
        cooldownSeconds: 60,
        maxRetries: 0,
        halfOpenProbeSeconds: 300,
      },
    });
  }

  /**
   * 按"主 Key → 备 Key → 跨供应商 → 明确失败"执行 AI 供应商调用。
   * 全链失败时 outcome.success=false、outcome.error 为 FallbackChainError
   * （message 含"无具备该能力(x)的可用供应商"明确语义）。
   */
  async execute<T>(
    req: AiProviderExecutionRequest<T>,
  ): Promise<FallbackOutcome<T>> {
    const chain = AI_PROVIDER_CAPABILITY_CHAINS[req.capability];
    if (!chain) {
      throw new InternalServerErrorException(
        `未声明的能力降级链 [capability=${req.capability}]`,
      );
    }
    await this.ensureIdempotency(req);

    const primaryKeys = await this.loadUsableKeys(chain.primary);
    const context: FallbackExecutionContext = {
      resourceId: `ai:${req.capability}:${req.userId}`,
      // 未提供时留 undefined，矩阵侧统一落 null
      traceId: req.traceId ?? req.requestId,
    };
    const crossProvider = chain.fallbacks.find((p) => req.executors[p]);
    const crossExecutor = crossProvider
      ? this.buildRotationExecutor(
          crossProvider,
          await this.loadUsableKeys(crossProvider),
          req.executors[crossProvider]!,
        )
      : this.buildNoFallbackExecutor(req.capability, chain.primary, chain.fallbacks);
    const chainText = [chain.primary, ...chain.fallbacks].join('→');

    const primaryExecutor = req.executors[chain.primary];
    return this.fallbackMatrix.executeWithFallback<T>(
      FallbackLayer.AI_PROVIDER,
      this.buildRotationExecutor(chain.primary, primaryKeys.slice(0, 1), primaryExecutor),
      [
        this.buildRotationExecutor(chain.primary, primaryKeys.slice(1), primaryExecutor),
        crossExecutor,
        async (): Promise<never> => {
          throw new Error(
            `AI 供应商兜底链全部失败：无具备该能力(${req.capability})的可用供应商（尝试链 ${chainText}）`,
          );
        },
      ],
      context,
    );
  }

  /** 从 outcome traces 提取主导失败类别（调用方错误映射用；无失败返回 null） */
  static dominantFailureCategory(
    traces: ReadonlyArray<{ error?: string }>,
  ): AiKeyFailureCategory | null {
    const found = new Set<AiKeyFailureCategory>();
    for (const t of traces) {
      const m = /category=(auth_failed|rate_limited|provider_error|network_error)/.exec(
        t.error ?? '',
      );
      if (m) found.add(m[1] as AiKeyFailureCategory);
    }
    const priority: AiKeyFailureCategory[] = [
      'auth_failed',
      'rate_limited',
      'network_error',
      'provider_error',
    ];
    return priority.find((c) => found.has(c)) ?? null;
  }

  /** 能力无降级供应商可用时的明确失败执行器（禁止静默换模型） */
  private buildNoFallbackExecutor(
    capability: AiProviderExecutionRequest<unknown>['capability'],
    primary: string,
    fallbacks: string[],
  ): () => Promise<never> {
    return async () => {
      throw new Error(
        fallbacks.length === 0
          ? `无具备该能力(${capability})的可用降级供应商（${primary} 为唯一声明供应商）`
          : `无具备该能力(${capability})的已接入降级供应商（声明链 ${fallbacks.join('→')} 均未提供执行器）`,
      );
    };
  }

  /**
   * 构建单通道执行器：对给定 Key 列表依序尝试，auth/rate 失败标记冷却后换下一 Key。
   * 列表为空时回退环境变量 Key（保持旧行为；env 调用失败同样写冷却标记）；
   * env 也未配置则抛"无可用 Key"明确错误。
   */
  private buildRotationExecutor<T>(
    provider: string,
    keys: ApiKeyEntity[],
    executor: ((ctx: AiKeyContext) => Promise<T>) | undefined,
  ): () => Promise<T> {
    return async () => {
      if (!executor) {
        throw new Error(`供应商 ${provider} 执行器未接入`);
      }
      let lastError: unknown = new Error(`供应商 ${provider} 无可用 Key`);
      for (const key of keys) {
        try {
          const ctx = { keyId: key.id, ...(await this.decryptKey(provider, key.id)) };
          const value = await executor(ctx);
          await this.trackUsage(key.id);
          return value;
        } catch (err) {
          await this.keyState.markCooldownIfEligible(key.id, err);
          lastError = err;
        }
      }
      const envCtx = this.buildEnvContext(provider);
      if (envCtx) {
        try {
          return await executor(envCtx);
        } catch (err) {
          await this.keyState.markCooldownIfEligible(envCtx.keyId, err);
          throw err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    };
  }

  /** 解密 DB Key（失败换下一 Key，日志不含密文内容） */
  private async decryptKey(
    provider: string,
    keyId: string,
  ): Promise<{ apiKey: string; apiSecret?: string }> {
    try {
      return await this.apiKeysService.getDecryptedKey(keyId);
    } catch (err) {
      this.logger.warn(
        `Key 解密失败（换下一 Key）provider=${provider} keyId=${keyId}: ${(err as Error).message}`,
      );
      throw new Error(`Key 解密失败 provider=${provider} keyId=${keyId}`);
    }
  }

  /** 用量落库（失败仅告警不阻断业务） */
  private async trackUsage(keyId: string): Promise<void> {
    try {
      await this.apiKeysService.incrementUsage(keyId);
    } catch (err) {
      this.logger.warn(`Key 用量统计失败 keyId=${keyId}: ${(err as Error).message}`);
    }
  }

  /** 加载供应商可用 Key：DB 活跃 Key（按创建序稳定排序）过滤冷却中的 Key */
  private async loadUsableKeys(provider: string): Promise<ApiKeyEntity[]> {
    try {
      const keys = await this.apiKeysService.loadActiveKeysByProvider(provider);
      keys.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const usable: ApiKeyEntity[] = [];
      for (const key of keys) {
        if (!(await this.keyState.isCoolingDown(key.id))) usable.push(key);
      }
      return usable;
    } catch (err) {
      this.logger.warn(
        `加载供应商 ${provider} Key 列表失败（按无 Key 处理走 env 回退）: ${(err as Error).message}`,
      );
      return [];
    }
  }

  /** env Key 回退上下文（未配置返回 null；不参与冷却过滤，见文件头取舍声明） */
  private buildEnvContext(provider: string): AiKeyContext | null {
    const envConf = PROVIDER_ENV_FALLBACK[provider];
    if (!envConf) return null;
    const apiKey = this.configService.get<string>(envConf.keyVar, '');
    if (!apiKey) return null;
    return {
      keyId: envKeyId(provider),
      apiKey,
      apiSecret: envConf.secretVar
        ? this.configService.get<string>(envConf.secretVar, '')
        : undefined,
    };
  }

  /** 生成类幂等：同 requestId 短窗口内重复请求直接拒绝（防重复计费/重复生成） */
  private async ensureIdempotency<T>(
    req: AiProviderExecutionRequest<T>,
  ): Promise<void> {
    if (req.capability === 'chat' || !req.requestId) return;
    const result = await this.keyState.tryAcquireIdempotency(
      req.capability,
      req.requestId,
    );
    if (result === 'duplicate') {
      throw new ConflictException(
        '重复的生成请求：requestId 处于幂等窗口内，请勿重复提交',
      );
    }
  }
}
