/**
 * 兜底服务模块 — 全局可注入
 *
 * 设计意图：
 *   1. @Global() 模块：所有业务模块均可直接注入 NetworkFallbackService / DataFallbackService /
 *      FallbackMatrixService（统一兜底矩阵骨架，Task 3.1）
 *   2. FallbackMatrixService 提供声明式多层兜底（8 层矩阵，见 fallback-strategy.types.ts），
 *      事件统一落 fallback_events 表；3.2-3.5 各链路接入 registerLayer/executeWithFallback
 *   3. 既有网络/数据降级服务保留（执行器角色），不依赖任何业务模块，避免循环依赖
 *
 * 实体发现：database.config.ts 的 ENTITY_GLOBS 已含 common/fallback/*.entity glob；
 * 本模块 forFeature 仅注册 FallbackEventEntity 的 Repository 注入令牌。
 * app.module.ts 已全局注册 FallbackModule，无需改动。
 *
 * 信息时效：截至 2026-08-14
 */
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NetworkFallbackService } from '../services/network-fallback.service';
import { DataFallbackService } from '../services/data-fallback.service';
import { FallbackMatrixService } from './fallback-matrix.service';
import { FallbackEventEntity } from './fallback-event.entity';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([FallbackEventEntity])],
  providers: [NetworkFallbackService, DataFallbackService, FallbackMatrixService],
  exports: [NetworkFallbackService, DataFallbackService, FallbackMatrixService],
})
export class FallbackModule {}
