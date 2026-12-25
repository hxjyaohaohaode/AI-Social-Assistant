import { Module } from '@nestjs/common';
import { QueueDepthGuardService } from './queue-depth-guard.service';

/**
 * 队列深度守卫模块
 * 导出 QueueDepthGuardService 供需要入队的业务模块注入使用
 */
@Module({
  providers: [QueueDepthGuardService],
  exports: [QueueDepthGuardService],
})
export class QueueDepthModule {}