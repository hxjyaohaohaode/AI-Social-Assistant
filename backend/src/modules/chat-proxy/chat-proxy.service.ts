﻿﻿import { Injectable, HttpException, HttpStatus, ServiceUnavailableException, UnauthorizedException, Logger, Inject, forwardRef, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { REDIS_DEFAULT_CLIENT } from '../../common/redis/redis.module';
import { ChatProxyDto } from './dto/chat-proxy.dto';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { AiProviderFallbackService } from '../api-keys/fallback/ai-provider-fallback.service';
import { AiProviderCallError } from '../api-keys/fallback/ai-provider-fallback.types';
import { ChatProxyPromptService } from './services/chat-proxy-prompt.service';

/**
 * AI 对话代理主服务（协调器）
 *
 * 职责：
 *   - API Key 获取（getApiKey，private）：从 ApiKeysService 加载活跃的 DeepSeek Key，失败时回退到环境变量
 *   - API Key 状态查询（getApiKeysStatus）：委托给 ChatProxyPromptService（实际实现源）
 *   - 限流（checkRateLimit）：基于 Redis INCR + EXPIRE 的固定窗口限流，3 秒内同一用户仅允许一次请求
 *   - 流式生成（createStream）：调用 DeepSeek API，解析 SSE 流，按 60ms 间隔批量 yield 内容
 *   - token 上限（maxTokensLimit）：服务端配置，忽略客户端透传（P0-06.4）
 *
 * P0-06 安全收敛：
 *   - getApiKey 改为 private，Key 不离开 Service 层；Controller 调用 createStream(dto, userId)
 *     时由本方法内部获取 Key，避免 Key 明文暴露到 Controller 层
 *   - token 上限由 CHAT_PROXY_MAX_TOKENS 配置（默认 4096），不再硬编码原值
 *
 * 安全审计修复（2026-07-31）：限流从进程内 Map 迁移到 Redis
 *   - 原实现 rateLimitMap: Map<string, RateLimitEntry> 仅单实例有效，多实例部署时限流失效
 *   - 改为 Redis Lua 脚本实现：key=`chat-proxy:rate:{userId}`，TTL=3 秒
 *   - 深度修复（2026-07-31 v2）：原 INCR + EXPIRE 两步非原子，INCR 成功但 EXPIRE 失败时
 *     键永不过期 → 用户被永久限流。改用 Lua 脚本原子执行 INCR + EXPIRE，杜绝竞态。
 *   - fail-closed：Redis 不可达时抛 ServiceUnavailableException(503)，
 *     拒绝所有 chat-proxy 请求，避免限流被绕过（参考 refresh-token-blacklist.service.ts 策略）
 *
 * 限流算法说明（固定窗口 + Lua 原子 INCR/EXPIRE）：
 *   - 首次请求：Lua 脚本内 INCR 返回 1，立即在同一原子操作内 EXPIRE 3 秒，允许通过
 *   - 3 秒内后续请求：Lua 脚本内 INCR 返回 >=2（不再触发 EXPIRE），抛 429
 *   - 3 秒后：键自动过期，下一次 INCR 重新从 1 开始
 *   - Lua 脚本在 Redis 内单次原子执行，无竞态窗口
 *
 * 设计意图（拆分说明）：
 *   原 ChatProxyService 同时承担"流式生成"与"系统提示词构建（800+ 行）"两项职责，
 *   违反"单文件不超过 300 行"的工程规范。现已将提示词构建能力拆分到：
 *   - ChatProxyPromptService：动态段落构建（normalizeContext / build*Section / getApiKeysStatus）
 *   - utils/system-prompt-part1..5.ts：5 段静态文本（按章节划分）
 *   本 Service 仅保留流式生成与 API Key 管理两项核心职责，并通过构造函数注入 PromptService
 *   委托构建系统提示词。
 *
 * 依赖关系：
 *   - ConfigService：读取 DEEPSEEK_API_KEY 环境变量作为密钥回退源；读取 CHAT_PROXY_MAX_TOKENS 配置上限
 *   - ApiKeysService（forwardRef）：从数据库加载/解密/递增使用 DeepSeek 密钥
 *   - AiProviderFallbackService（forwardRef + Optional，Task 3.3）：AI_PROVIDER 兜底矩阵
 *     （主 Key→备 Key→跨供应商降级→明确失败；注入后 createStream 走矩阵路径，
 *     未注入时走 legacy 单 Key 路径保持既有行为）
 *   - ChatProxyPromptService：构建系统提示词与查询 API Key 状态
 *   - Redis（REDIS_DEFAULT_CLIENT）：分布式限流，多实例共享计数
 *
 * 信息时效：截至 2026-08-14（Task 3.3 接入兜底矩阵）
 * 来源：
 *   - ioredis INCR https://github.com/redis/ioredis#incr
 *   - Redis 限流模式 https://redis.io/docs/manual/patterns/distributed-locks/
 */
@Injectable()
export class ChatProxyService {
  private readonly logger = new Logger(ChatProxyService.name);

  /** Redis 键前缀：chat-proxy:rate:{userId} */
  private static readonly RATE_LIMIT_KEY_PREFIX = 'chat-proxy:rate:';
  /** 限流窗口（秒）：3 秒内同一用户仅允许一次请求 */
  private static readonly RATE_LIMIT_WINDOW_SECONDS = 3;
  /** 窗口内允许的最大请求数（固定窗口=1，即 3 秒内仅 1 次） */
  private static readonly RATE_LIMIT_MAX_REQUESTS = 1;

  /**
   * Lua 脚本：原子化 INCR + EXPIRE。
   *
   * 设计意图（深度修复 2026-07-31 v2）：
   *   原实现分两步调用 `redis.incr(key)` 与 `redis.expire(key, 3)`，二者非原子。
   *   故障场景：INCR 成功返回 1 后，EXPIRE 因网络抖动/Redis 重启/连接断开而失败，
   *   键将永不过期，后续所有请求 INCR 返回 >=2 → 用户被永久限流。
   *
   *   Lua 脚本在 Redis 服务端单次原子执行（Redis 单线程模型保证），要么 INCR 与
   *   EXPIRE 全部成功，要么全部不执行，彻底消除竞态。
   *
   * 脚本逻辑：
   *   1. INCR KEYS[1]（键不存在时创建并返回 1，存在时自增）
   *   2. 仅当 count === 1（首次请求）时 EXPIRE KEYS[1] ARGV[1]（开启新窗口）
   *   3. 返回 count
   *
   * 来源：
   *   - Redis Lua scripting https://redis.io/docs/manual/patterns/distributed-locks/
   *   - ioredis eval API https://github.com/redis/ioredis#lua-scripting
   */
  private static readonly RATE_LIMIT_LUA_SCRIPT = `local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count`;

  constructor(
    private configService: ConfigService,
    @Inject(forwardRef(() => ApiKeysService))
    private readonly apiKeysService: ApiKeysService,
    private readonly promptService: ChatProxyPromptService,
    @Inject(REDIS_DEFAULT_CLIENT) private readonly redis: Redis,
    // Task 3.3：AI_PROVIDER 兜底矩阵（多 Key 轮换 + 跨供应商降级链）。
    // @Optional 保持向后兼容：未注入（如旧测试直构）时走 legacy 单 Key 路径。
    @Optional() @Inject(forwardRef(() => AiProviderFallbackService))
    private readonly aiProviderFallback?: AiProviderFallbackService,
  ) { }

  /**
   * 获取 DeepSeek API Key。
   *
   * 策略：
   *   1. 优先从数据库加载活跃密钥（随机挑选一条，避免单 Key 过载）
   *   2. 解密并递增使用计数（用于配额追踪）
   *   3. 数据库查询失败时回退到环境变量 DEEPSEEK_API_KEY
   *
   * P0-06.3: 改为 private，Key 不离开 Service 层。Controller 通过 createStream
   * 间接调用本方法，避免 Key 明文暴露到 Controller 层。
   *
   * @returns 解密后的 API Key 字符串，未配置时返回空串
   */
  private async getApiKey(): Promise<string> {
    try {
      const keys = await this.apiKeysService.loadActiveKeysByProvider('deepseek');
      if (keys.length > 0) {
        const key = keys[Math.floor(Math.random() * keys.length)];
        const decrypted = await this.apiKeysService.getDecryptedKey(key.id);
        await this.apiKeysService.incrementUsage(key.id);
        this.logger.log('从数据库加载DeepSeek API Key成功');
        return decrypted.apiKey || '';
      }
    } catch (err) {
      this.logger.warn(`从数据库加载DeepSeek Key失败，回退到环境变量: ${(err as Error).message}`);
    }
    return this.configService.get<string>('DEEPSEEK_API_KEY', '');
  }

  /**
   * 查询所有 AI 提供商的 API Key 配置状态。
   *
   * 委托说明：
   *   实际实现位于 ChatProxyPromptService.getApiKeysStatus。
   *   本方法保留是为了维持 public API 兼容（原 ChatProxyService.getApiKeysStatus 签名不变）。
   */
  async getApiKeysStatus(): Promise<Record<string, { configured: boolean; provider: string }>> {
    return this.promptService.getApiKeysStatus();
  }

  /**
   * 固定窗口限流：同一 userId 在 3 秒内仅允许一次请求。
   *
   * 实现说明（Redis Lua 脚本原子 INCR + EXPIRE）：
   *   1. 通过 `redis.eval(script, 1, key, ttl)` 单次原子调用
   *   2. Lua 脚本内：INCR `chat-proxy:rate:{userId}`，若 count===1 则 EXPIRE ttl 秒
   *   3. 脚本返回 count，service 根据 count > MAX 判定是否限流
   *
   * 原子性保证：
   *   Redis 单线程模型 + Lua 脚本原子执行，INCR 与 EXPIRE 不可分割。
   *   消除原两步实现中"INCR 成功 EXPIRE 失败 → 键永不过期 → 用户永久限流"的竞态。
   *
   * fail-closed 策略：
   *   Redis 不可达时抛 ServiceUnavailableException(503)，拒绝请求。
   *   设计意图：宁可拒绝所有 chat-proxy 请求，也不允许限流被绕过导致 DeepSeek API 被刷量。
   *   参考实现：refresh-token-blacklist.service.ts
   *
   * @param userId 已认证用户 ID
   * @throws HttpException(429) 3 秒窗口内重复请求
   * @throws ServiceUnavailableException(503) Redis 不可达
   */
  async checkRateLimit(userId: string): Promise<void> {
    // 防御性校验：userId 必填（controller 已保证，此处双重防御）
    if (!userId || typeof userId !== 'string' || userId.trim().length === 0) {
      this.logger.warn('checkRateLimit 跳过：userId 为空');
      throw new HttpException('用户未认证', HttpStatus.UNAUTHORIZED);
    }

    const key = `${ChatProxyService.RATE_LIMIT_KEY_PREFIX}${userId}`;

    let count: number;
    try {
      // 原子化 INCR + EXPIRE：Lua 脚本在 Redis 服务端单次执行，无竞态窗口
      // eval 参数：脚本、KEYS 数量、KEYS[1]=key、ARGV[1]=TTL 秒数
      count = await this.redis.eval(
        ChatProxyService.RATE_LIMIT_LUA_SCRIPT,
        1,
        key,
        ChatProxyService.RATE_LIMIT_WINDOW_SECONDS,
      ) as number;
    } catch (error) {
      // fail-closed：Redis 不可达时拒绝请求，避免限流被绕过
      this.logger.error(
        `chat-proxy rate limit unavailable: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw new ServiceUnavailableException('chat-proxy rate limit unavailable');
    }

    // 窗口内超过最大请求数：拒绝
    if (count > ChatProxyService.RATE_LIMIT_MAX_REQUESTS) {
      this.logger.debug(
        `用户 ${userId} 触发限流（窗口内第 ${count} 次请求，上限 ${ChatProxyService.RATE_LIMIT_MAX_REQUESTS}）`,
      );
      throw new HttpException('发送过于频繁，请稍后再试', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /**
   * P0-06.4: token 上限服务端配置。
   *
   * 从 CHAT_PROXY_MAX_TOKENS 读取（默认 4096），防御性校验：若配置为非正数
   * 或 NaN（如误填字符串/负数），回退到默认 4096，避免 DeepSeek API 拒绝请求。
   */
  private get maxTokensLimit(): number {
    const configured = this.configService.get<number>('CHAT_PROXY_MAX_TOKENS', 4096);
    return Number.isFinite(configured) && configured > 0 ? configured : 4096;
  }

  /**
   * 调用 DeepSeek API 进行流式对话生成。
   *
   * Task 3.3（2026-08-14）：接入 AI_PROVIDER 兜底矩阵（多 Key 轮换 + 跨供应商降级链）。
   * 重试边界：矩阵 executor 仅负责"打开流"（fetch + 响应头检查，未产出任何 chunk），
   * 此阶段的 401/403/429 触发切 Key 重试；一旦流建立成功进入读取阶段，失败不再
   * 重试（防止重复产出内容）。未注入兜底服务时走 legacy 单 Key 路径（行为不变）。
   *
   * P0-06.3: API Key 在本方法内部获取，Key 不离开 Service 层。
   * P0-06.4: token 上限由服务端配置决定（CHAT_PROXY_MAX_TOKENS，默认 4096）。
   *
   * 执行流程：
   *   1. 委托 PromptService 构建系统提示词，构造 messages（system + 历史）
   *   2. 打开流：兜底矩阵路径（主 Key→备 Key→降级链）或 legacy 单 Key
   *   3. 解析 SSE 流：按行读取 data: 前缀，JSON.parse 提取 delta.content
   *   4. 按 60ms 间隔批量 yield，减少前端渲染压力
   *
   * @param dto 对话请求 DTO（messages + context）
   * @param userId 已认证用户 ID（P0-06.5：限流绑定用户身份，此处用于审计日志）
   * @yields { content: string } 内容块
   */
  async *createStream(dto: ChatProxyDto, userId: string): AsyncGenerator<{ content: string }> {
    // P0-06.5: 记录已认证用户 ID 用于审计追踪（不含 Key 明文）
    this.logger.debug(`[chat-proxy] 用户 ${userId} 发起流式请求`);

    const systemPrompt = await this.promptService.buildSystemPrompt(dto.context);
    // P1（2026-08）：剥离客户端提供的 system 消息——服务端 system prompt 是唯一来源。
    // 客户端 system 内容若有价值，以 <user_context> 标签拼入首个 user 消息并截断，
    // 防止客户端伪造/覆盖系统指令（prompt 注入提权）。
    const sanitized = this.sanitizeClientMessages(dto.messages);
    const messages = [
      { role: 'system', content: systemPrompt },
      ...sanitized,
    ];

    const reader = this.aiProviderFallback
      ? await this.openStreamWithFallback(messages, userId)
      : await this.openStreamLegacy(messages);

    yield* this.pumpChunks(reader);
  }

  /** 客户端 system 上下文拼入 user 消息的最大字符数 */
  private static readonly MAX_USER_CONTEXT_CHARS = 2000;

  /**
   * P1（2026-08）：剥离客户端提供的 system 消息，服务端 system prompt 唯一来源。
   *
   * 处理规则：
   *   1. 所有 role=system 的客户端消息从最终 messages 中移除
   *   2. 其非空内容合并、截断至 2000 字符后以 <user_context> 标签拼入首个 user 消息
   *      （无 user 消息时作为独立 user 消息插入队首），保留上下文价值但不具备 system 权威性
   *
   * @returns 仅含 user/assistant 角色的消息数组
   */
  private sanitizeClientMessages(
    messages: ChatProxyDto['messages'],
  ): Array<{ role: 'user' | 'assistant'; content: string }> {
    const userContext = messages
      .filter((m) => m.role === 'system')
      .map((m) => (m.content ?? '').trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, ChatProxyService.MAX_USER_CONTEXT_CHARS);

    const rest = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    if (userContext) {
      const wrapped = `<user_context>\n${userContext}\n</user_context>\n\n`;
      const firstUserIdx = rest.findIndex((m) => m.role === 'user');
      if (firstUserIdx >= 0) {
        rest[firstUserIdx] = { ...rest[firstUserIdx], content: `${wrapped}${rest[firstUserIdx].content}` };
      } else {
        rest.unshift({ role: 'user', content: `<user_context>\n${userContext}\n</user_context>` });
      }
    }
    return rest;
  }

  /**
   * legacy 单 Key 路径（未注入兜底服务时；行为与 Task 3.3 前完全一致）。
   */
  private async openStreamLegacy(
    messages: Array<{ role: string; content: string }>,
  ): Promise<ReadableStreamDefaultReader<Uint8Array>> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      throw new ServiceUnavailableException('AI助手服务未配置，请在系统设置>API密钥中添加DeepSeek Key');
    }
    try {
      return await this.openDeepSeekStream(apiKey, messages);
    } catch (err) {
      throw this.toLegacyStreamError(err);
    }
  }

  /**
   * 兜底矩阵路径（Task 3.3）：executor 打开 DeepSeek 流（未产出任何 chunk 前），
   * 主 Key 401/403/429 自动切备 Key，全 Key 失败走能力链降级（chat: deepseek→coze，
   * coze 执行器未接入时明确失败）。全链失败按主导失败类别映射用户可见错误。
   */
  private async openStreamWithFallback(
    messages: Array<{ role: string; content: string }>,
    userId: string,
  ): Promise<ReadableStreamDefaultReader<Uint8Array>> {
    const outcome = await this.aiProviderFallback!.execute<
      ReadableStreamDefaultReader<Uint8Array>
    >({
      capability: 'chat',
      userId,
      executors: {
        deepseek: async (ctx) => this.openDeepSeekStream(ctx.apiKey, messages),
      },
    });
    if (outcome.success && outcome.value) {
      return outcome.value;
    }
    const category = AiProviderFallbackService.dominantFailureCategory(outcome.traces);
    if (category === 'auth_failed') {
      throw new UnauthorizedException('DeepSeek API Key 全部失效，请在系统设置>API密钥检查配置');
    }
    if (category === 'rate_limited') {
      throw new HttpException('AI服务繁忙（全部 Key 限流中），请稍后重试', 429);
    }
    throw new ServiceUnavailableException('AI服务暂不可用（供应商兜底链全部失败），请稍后重试');
  }

  /**
   * 以指定 Key 打开 DeepSeek 流（fetch + 响应头检查 + 获取 reader；不读取 chunk）。
   * 错误统一为 AiProviderCallError（不含 Key 明文与响应体，供轮换层判定类别）。
   */
  private async openDeepSeekStream(
    apiKey: string,
    messages: Array<{ role: string; content: string }>,
  ): Promise<ReadableStreamDefaultReader<Uint8Array>> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      this.logger.warn('DeepSeek API请求超时(60s)，主动中断');
      controller.abort();
    }, 60000);

    let response: Response;
    try {
      response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          // 已下线模型清理：deepseek-chat → deepseek-v4-pro
          model: 'deepseek-v4-pro',
          messages,
          stream: true,
          temperature: 0.22,
          // P0-06.4: 服务端配置上限，忽略客户端透传；默认 4096，可由 CHAT_PROXY_MAX_TOKENS 配置
          max_tokens: this.maxTokensLimit,
          top_p: 0.55,
        }),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      if ((err as Error).name === 'AbortError') {
        throw new AiProviderCallError('deepseek', 'network_error');
      }
      throw new AiProviderCallError('deepseek', 'network_error');
    }

    if (!response.ok) {
      clearTimeout(timeoutId);
      // 不读响应体：防供应商错误文本进入日志/事件（Key 安全与信息最小化）
      if (response.status === 401 || response.status === 403) {
        throw new AiProviderCallError('deepseek', 'auth_failed', response.status);
      }
      if (response.status === 429) {
        throw new AiProviderCallError('deepseek', 'rate_limited', response.status);
      }
      throw new AiProviderCallError('deepseek', 'provider_error', response.status);
    }

    const body = response.body;
    if (!body) {
      clearTimeout(timeoutId);
      throw new AiProviderCallError('deepseek', 'provider_error');
    }
    const reader = body.getReader();
    clearTimeout(timeoutId);
    return reader;
  }

  /**
   * AiProviderCallError → legacy 异常类型映射（保持 Task 3.3 前的既有行为：
   * 401/403 → UnauthorizedException；429 → HttpException(429)；超时/其他 → 503）。
   */
  private toLegacyStreamError(err: unknown): Error {
    if (err instanceof AiProviderCallError) {
      if (err.category === 'auth_failed') {
        return new UnauthorizedException('DeepSeek API Key无效，请检查配置');
      }
      if (err.category === 'rate_limited') {
        return new HttpException('AI服务繁忙，请稍后重试', 429);
      }
      if (err.category === 'network_error') {
        return new ServiceUnavailableException('AI服务响应超时(60s)，请稍后重试');
      }
      return new ServiceUnavailableException(`DeepSeek API错误: ${err.statusCode ?? 'unknown'}`);
    }
    return err instanceof Error ? err : new Error(String(err));
  }

  /**
   * 流读取与批量 yield（60ms 聚合）。
   * 此阶段已越过"未产出 chunk 前"边界：任何失败直接抛出，不做 Key 轮换重试。
   */
  private async *pumpChunks(
    reader: ReadableStreamDefaultReader<Uint8Array>,
  ): AsyncGenerator<{ content: string }> {
    const decoder = new TextDecoder();
    let buffer = '';
    let chunkBuffer = '';
    let lastFlush = Date.now();
    const FLUSH_INTERVAL = 60;

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        if (chunkBuffer) {
          yield { content: chunkBuffer };
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const data = trimmed.slice(6);
        if (data === '[DONE]') {
          if (chunkBuffer) {
            yield { content: chunkBuffer };
          }
          return;
        }
        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta;
          if (delta?.content) {
            chunkBuffer += delta.content;
            const now = Date.now();
            if (now - lastFlush >= FLUSH_INTERVAL) {
              yield { content: chunkBuffer };
              chunkBuffer = '';
              lastFlush = now;
            }
          }
        } catch {
          // skip malformed JSON
        }
      }
    }
  }
}