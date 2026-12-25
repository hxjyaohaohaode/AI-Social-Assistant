import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversionEventEntity } from './entities/conversion-event.entity';
import { CustomerEntity } from '../customer-followup/entities/customer.entity';
import { LeadEntity } from '../lead-engine/lead.entity';
import { LeadEngineModule } from '../lead-engine/lead-engine.module';
import { ConversionTrackingController } from './conversion-tracking.controller';
import { ConversionTrackingService } from './services/conversion-tracking.service';
import { RepurchaseAnalysisService } from './services/repurchase-analysis.service';

/**
 * 转化追踪模块
 *
 * 设计意图：
 *   1. 承载客户闭环的「转化追踪」与「复购追踪」环节
 *   2. 提供转化事件持久化、LTV 计算、漏斗分析、复购分析能力
 *   3. 与 customer-followup 模块互补：后者聚焦"跟进任务"，
 *      本模块聚焦"转化事件 + LTV + 复购周期"
 *
 * 信息时效：截至 2026-07-18
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([
            ConversionEventEntity,
            // Task 4.2 第 7 跳：转化回写客户/线索状态 + 内容归因透传
            CustomerEntity,
            LeadEntity,
        ]),
        // Task 4.2 第 8 跳：转化回流评分模型（LeadScoringService，无反向依赖无循环）
        LeadEngineModule,
    ],
    controllers: [ConversionTrackingController],
    providers: [ConversionTrackingService, RepurchaseAnalysisService],
    exports: [ConversionTrackingService, RepurchaseAnalysisService],
})
export class ConversionTrackingModule { }
