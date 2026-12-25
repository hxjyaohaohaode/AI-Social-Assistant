import { Injectable, ExecutionContext, Logger } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerException, ThrottlerLimitDetail, ThrottlerRequest } from '@nestjs/throttler';

/**
 * 自定义限流守卫
 *
 * 设计意图（依据任务清单修复6）：
 * 1. 移除 GET 请求的全量豁免——所有方法均受限流保护
 * 2. 按身份维度限流：已登录用户用 userId，未登录用 IP
 *    避免多用户共享 IP 时互相影响，也避免匿名爬虫耗尽全局配额
 * 3. 按 HTTP 方法区分阈值：
 *    - GET 请求：300/分钟（读操作频率高，放宽）
 *    - POST/PUT/DELETE：100/分钟（写操作风险高，收紧）
 * 4. 仍允许特定接口用 @Throttle 装饰器覆盖（如 auth/login 收紧到 5/分钟）
 *
 * 实现原理：
 * - ThrottlerModule 注册 'get' 和 'mutate' 两个 throttler
 * - handleRequest 根据 method 跳过不适用的默认 throttler
 *   （GET 只走 'get' throttler，写操作只走 'mutate' throttler）
 * - @Throttle 装饰器按 throttler name 覆盖 limit/ttl，不受跳过逻辑影响
 *   （但 'default' name 不再有效，需用 'get' 或 'mutate'）
 */
@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  private readonly logger = new Logger(CustomThrottlerGuard.name);

  /**
   * 限流跟踪键：已登录用户用 userId，未登录用 IP
   * 实现"按用户限流"而非"按 IP 限流"，避免 NAT/代理后多用户互相影响
   *
   * 修复（P1）：仅在 req.user 存在且携带有效 id 时才使用 userId 维度，
   * 否则一律回退 IP——防止 user 对象存在但 id 缺失/为空时生成 "user:undefined"
   * 这类共享桶（所有异常请求被合并到同一个计数器，形成变相全局限流）。
   */
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const userId = req?.user?.id;
    if (userId !== undefined && userId !== null && `${userId}`.length > 0) {
      return `user:${userId}`;
    }
    const ip = req?.ip ?? 'unknown';
    return `ip:${ip}`;
  }

  protected async handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    const { context, throttler } = requestProps;
    const request = context.switchToHttp().getRequest();
    const method = request.method as string;

    // 根据 HTTP 方法跳过不适用的默认 throttler
    // 'get' throttler（300/min）仅对 GET 请求生效
    // 'mutate' throttler（100/min）仅对 POST/PUT/DELETE/PATCH 生效
    // @Throttle 装饰器配置的额外限流不受此跳过逻辑影响
    if (throttler.name === 'get' && method !== 'GET') {
      return true;
    }
    if (throttler.name === 'mutate' && method === 'GET') {
      return true;
    }

    return super.handleRequest(requestProps);
  }

  protected async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const request = context.switchToHttp().getRequest();
    // 复用 getTracker 的空值防御逻辑，保证日志 tracker 与限流桶一致
    const tracker = await this.getTracker(request);
    this.logger.warn(
      `Rate limit exceeded: ${request.method} ${request.url} - tracker=${tracker} - key=${throttlerLimitDetail.key}`,
    );
    throw new ThrottlerException();
  }
}
