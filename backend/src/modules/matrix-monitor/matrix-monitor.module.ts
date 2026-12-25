import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountHealthEntity } from './entities/account-health.entity';
import { AccountHealthService } from './services/account-health.service';
import { AccountHealthController } from './controllers/account-health.controller';
// Task 3.4：兜底矩阵事件只读查询（矩阵监控页兜底视角）
import { FallbackEventsController } from './controllers/fallback-events.controller';
import { FallbackEventEntity } from '../../common/fallback/fallback-event.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { PublishRecordEntity } from '../publish/entities/publish-record.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { AiStudioModule } from '../ai-studio/ai-studio.module';

/**
 * MatrixMonitorModule — 账号矩阵业务健康度诊断模块（Task 2.4）。
 *
 * 设计意图：
 *   1. 与 matrix 模块的 infra 健康度服务（AccountHealthService）解耦
 *      - matrix 模块：关注 Cookie/Token 凭证有效性（基础设施层）
 *      - 本模块：关注内容/互动/增长/一致性/风险（业务层）
 *   2. 注册 PlatformAccountEntity/PublishRecordEntity/ContentStatEntity 三个外部实体
 *      用于查询账号、发布记录、内容统计
 *   3. 导入 AiStudioModule 调用 DeepSeek 生成 AI 诊断报告
 *
 * 信息时效：截至 2026-07-18
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      AccountHealthEntity,
      PlatformAccountEntity,
      PublishRecordEntity,
      ContentStatEntity,
      FallbackEventEntity,
    ]),
    AiStudioModule,
  ],
  controllers: [AccountHealthController, FallbackEventsController],
  providers: [AccountHealthService],
  exports: [AccountHealthService],
})
export class MatrixMonitorModule {}
