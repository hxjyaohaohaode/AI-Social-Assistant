import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Queue } from 'bullmq';

/**
 * 队列深度检查结果
 */
export interface QueueDepthResult {
  /** 是否允许入队 */
  allowed: boolean;
  /** 队列名称 */
  queueName: string;
  /** 当前深度（waiting + active） */
  currentDepth: number;
  /** 深度阈值 */
  threshold: number;
}

/**
 * 队列深度守卫服务
 *
 * 设计意图：
 * 1. 在任务入队前检查队列堆积深度，防止队列雪崩导致系统降级
 * 2. 深度 = waiting + active，超过阈值（500）则拒绝入队并返回 503
 * 3. 通过 BullMQ Queue 对象的 getWaitingCount/getActiveCount 获取实时深度
 * 4. 触发降级时记录告警日志，便于运维介入
 */
@Injectable()
export class QueueDepthGuardService {
  /** 队列深度阈值，超过则拒绝入队触发降级保护 */
  public static readonly DEPTH_THRESHOLD = 500;

  private readonly logger = new Logger(QueueDepthGuardService.name);

  /**
   * 检查队列深度，返回结构化结果
   * @param queue BullMQ 队列实例
   */
  async checkQueue(queue: Queue): Promise<QueueDepthResult> {
    const queueName = queue.name;
    const [waiting, active] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
    ]);
    const currentDepth = waiting + active;
    const threshold = QueueDepthGuardService.DEPTH_THRESHOLD;
    const allowed = currentDepth <= threshold;
    return { allowed, queueName, currentDepth, threshold };
  }

  /**
   * 断言队列可用，超限时抛出 503 异常
   * 在入队前调用，防止队列堆积导致系统雪崩
   * @throws ServiceUnavailableException 队列深度超限时
   */
  async assertQueueAvailable(queue: Queue): Promise<void> {
    const result = await this.checkQueue(queue);
    if (!result.allowed) {
      this.logger.warn(
        `队列深度超限 降级保护 queue=${result.queueName} depth=${result.currentDepth} threshold=${result.threshold}`,
      );
      throw new ServiceUnavailableException({
        code: 503,
        message: '队列深度超限，系统降级保护中',
        data: {
          queueName: result.queueName,
          currentDepth: result.currentDepth,
          threshold: result.threshold,
        },
      });
    }
  }

  /**
   * 批量断言多个队列均可用，任一超限即抛出 503 异常
   *
   * 设计意图（依据任务清单修复7）：
   * 之前 QueueDepthGuard 仅在 publish 队列入队点调用，ai-generation / collection / mixcut
   * 队列的入队点未接入深度检查，存在堆积雪崩风险。此通用方法供所有队列的入队点统一调用。
   *
   * 使用示例：
   *   await this.queueDepthGuard.assertAllQueuesAvailable([
   *     this.aiGenerationQueue,
   *     this.collectionQueue,
   *     this.mixcutQueue,
   *   ]);
   *
   * @param queues BullMQ 队列实例数组
   * @throws ServiceUnavailableException 任一队列深度超限时
   */
  async assertAllQueuesAvailable(queues: Queue[]): Promise<void> {
    for (const queue of queues) {
      await this.assertQueueAvailable(queue);
    }
  }
}