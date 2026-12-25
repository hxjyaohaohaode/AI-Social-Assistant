import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';
import { MetricsRoutePerformanceEntity } from './entities/metrics-route-performance.entity';
import { MetricsWebVitalsEntity } from './entities/metrics-web-vitals.entity';

/**
 * 前端性能指标模块（Task 2.3 / M-04）。
 *
 * 独立于 analytics 模块：analytics 承载业务数据分析（看板/趋势/排行），
 * metrics 承载前端性能监控（路由耗时 / Web Vitals），数据域与消费方不同。
 * 实体经 database.config.ts 的 modules 目录 entity glob 自动发现。
 *
 * 信息时效：截至 2026-08-14
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([MetricsRoutePerformanceEntity, MetricsWebVitalsEntity]),
  ],
  controllers: [MetricsController],
  providers: [MetricsService],
  exports: [MetricsService],
})
export class MetricsModule {}
