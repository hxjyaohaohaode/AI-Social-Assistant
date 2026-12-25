/**
 * 实时推送模块 — 全局可注入
 *
 * 设计意图：
 *   1. @Global() 模块：其他业务模块无需再 import RealtimeModule 即可使用 RealtimeService
 *   2. 导入 JwtModule：RealtimeGateway 需要在连接握手时验证 JWT
 *   3. 导出 RealtimeService：供 Queue/Notification/AiStudio 等模块注入使用
 *   4. 不依赖任何业务模块，避免循环依赖
 *
 * 信息时效：截至 2026-07-19
 */
import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeService } from './realtime.service';

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [RealtimeGateway, RealtimeService],
  exports: [RealtimeService],
})
export class RealtimeModule {}
