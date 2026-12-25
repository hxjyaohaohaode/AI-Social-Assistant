import { Module, Global } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataExportService } from './services/data-export.service';
import { CsvExporterService } from './services/csv-exporter.service';
import { ExcelExporterService } from './services/excel-exporter.service';
import { DataExportController } from './controllers/data-export.controller';
import { TopicEntity } from '../topic-planner/topic.entity';
import { ContentEntity } from '../content/entities/content.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { LeadEntity } from '../lead-engine/lead.entity';
import { AiGenerationHistoryEntity } from '../ai-studio/entities/ai-generation-history.entity';
import { AuditLogEntity } from '../../common/entities/audit-log.entity';
import { AnalyticsModule } from '../analytics/analytics.module';

/**
 * DataExportModule — 数据导出模块（Task 3.3）。
 *
 * 设计意图：
 *   1. @Global() 模块：导出能力是横切关注点，任何模块都可直接注入 DataExportService
 *   2. 直接注册各业务模块的 Entity Repository，避免对每个模块的 Service 耦合
 *   3. 导入 AnalyticsModule 复用其 AnalyticsService（数据看板导出复用现有指标聚合逻辑）
 *   4. CsvExporterService / ExcelExporterService 为纯工具类，无业务依赖
 *
 * 依赖说明：
 *   - exceljs 4.4.0（已在 package.json 中添加）
 *   - CSV 手写实现（无外部依赖）
 *   - FileInterceptor 来自 @nestjs/platform-express（已在主依赖中）
 *
 * 信息时效：截至 2026-07-18
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      TopicEntity,
      ContentEntity,
      ContentStatEntity,
      LeadEntity,
      AiGenerationHistoryEntity,
      AuditLogEntity,
    ]),
    // 复用 AnalyticsService 提供 dashboard 数据导出
    AnalyticsModule,
  ],
  controllers: [DataExportController],
  providers: [DataExportService, CsvExporterService, ExcelExporterService],
  exports: [DataExportService, CsvExporterService, ExcelExporterService],
})
export class DataExportModule {}
