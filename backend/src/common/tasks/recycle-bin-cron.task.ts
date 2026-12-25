/**
 * 回收站定时清理任务 — 每天凌晨 3 点清理过期项
 *
 * 设计意图：
 *   1. @Cron('0 3 * * *')：每天 03:00 自动执行（业务低峰期）
 *   2. 调用 RecycleBinService.clearExpired 标记过期项为 permanently_deleted
 *   3. 容错：清理失败不影响应用运行，仅记录日志
 *   4. 保留记录用于审计：不物理删除，仅状态变更
 *
 * 信息时效：截至 2026-07-19，基于 @nestjs/schedule 5.x 官方文档
 * 来源：https://docs.nestjs.com/techniques/task-scheduling
 */
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { RecycleBinService } from '../services/recycle-bin.service';

@Injectable()
export class RecycleBinCronTask {
  private readonly logger = new Logger(RecycleBinCronTask.name);

  constructor(private readonly recycleService: RecycleBinService) {}

  /**
   * 每天凌晨 3 点清理过期回收站项
   * 触发时间：03:00:00（按服务器本地时区）
   */
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async clearExpiredItems(): Promise<void> {
    try {
      this.logger.log('开始清理过期回收站项...');
      const result = await this.recycleService.clearExpired();
      this.logger.log(`清理完成: 共清理 ${result.cleared} 项`);
    } catch (error) {
      this.logger.error(
        `清理过期回收站项失败: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }
}
