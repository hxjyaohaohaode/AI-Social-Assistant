import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompetitorAccountEntity } from './entities/competitor-account.entity';
import { CompetitorContentEntity } from './entities/competitor-content.entity';
import { CompetitorAnalysisEntity } from './entities/competitor-analysis.entity';
import { SentimentAlertEntity } from './entities/sentiment-alert.entity';
import { CompetitorMonitorService } from './services/competitor-monitor.service';
import { SentimentAlertService } from './services/sentiment-alert.service';
import { CompetitorMonitorController } from './competitor-monitor.controller';
import { PlatformAdapterModule } from '../platform-adapter/platform-adapter.module';
import { AiStudioModule } from '../ai-studio/ai-studio.module';
import { MatrixModule } from '../matrix/matrix.module';
import { NotificationModule } from '../notification/notification.module';

/**
 * CompetitorMonitorModule — 竞品监测模块（Task 1.8）。
 *
 * 设计意图：
 *   1. 注册 4 个实体：competitor_accounts/competitor_contents/competitor_analyses/sentiment_alerts
 *   2. 导入 PlatformAdapterModule（@Global）调用 searchVideos 抓取竞品内容
 *   3. 导入 AiStudioModule 调用 DeepSeek 做内容策略分析与情感检测
 *   4. 导入 MatrixModule 获取 SecurityService（解密 OAuth 账号 accessToken）
 *   5. 导入 NotificationModule 推送高严重度舆情告警
 *
 * 循环依赖说明：
 *   - 无循环依赖：CompetitorMonitor 单向依赖上述模块
 *   - forwardRef 仅作未来扩展预留，当前未触发循环
 *
 * 信息时效：截至 2026-07-18
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([
            CompetitorAccountEntity,
            CompetitorContentEntity,
            CompetitorAnalysisEntity,
            SentimentAlertEntity,
        ]),
        // PlatformAdapterModule 已 @Global()，显式导入仅为语义清晰
        PlatformAdapterModule,
        // AiStudioModule 提供 AiGenerationService（封装 DeepSeek 调用 + 历史记录）
        AiStudioModule,
        // MatrixModule 提供 SecurityService（解密 accessToken）
        MatrixModule,
        // NotificationModule 提供 NotificationService（推送高严重度告警）
        NotificationModule,
    ],
    controllers: [CompetitorMonitorController],
    providers: [CompetitorMonitorService, SentimentAlertService],
    exports: [CompetitorMonitorService, SentimentAlertService],
})
export class CompetitorMonitorModule { }
