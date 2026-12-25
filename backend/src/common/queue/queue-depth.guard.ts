import { ServiceUnavailableException } from '@nestjs/common';

/**
 * 队列深度超限异常
 *
 * 供 Service 层在入队前显式抛出，统一为 503 响应。
 * 与 QueueDepthGuardService.assertQueueAvailable 等价，提供独立构造入口
 * 便于在非注入场景（如静态工具方法）中复用结构化错误。
 */
export class QueueDepthExceededException extends ServiceUnavailableException {
  constructor(queueName: string, currentDepth: number, threshold: number) {
    super({
      code: 503,
      message: '队列深度超限，系统降级保护中',
      data: { queueName, currentDepth, threshold },
    });
  }
}