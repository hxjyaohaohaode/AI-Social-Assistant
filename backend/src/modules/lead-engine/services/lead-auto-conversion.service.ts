import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LeadEntity } from '../lead.entity';
import { LeadScoringService } from './lead-scoring.service';
import { CustomerFollowupService } from '../../customer-followup/customer-followup.service';
import { NotificationService } from '../../notification/notification.service';

/**
 * 自动转化服务
 * 职责：
 * 1. 定时扫描高分线索（每 10 分钟），自动分配跟进任务
 * 2. 调用 CustomerFollowupService.createTask 创建跟进任务，打通线索→跟进链路
 * 3. 高分线索自动转化后发送通知，确保团队及时响应
 * 4. 支持手动触发转化与配置默认分配策略
 * 支撑 12 步闭环中「线索捕获→转化跟进」的自动衔接
 *
 * 信息时效：截至 2026-07-18（已迁移至 customer-followup 模块）
 */
@Injectable()
export class LeadAutoConversionService {
  private readonly logger = new Logger(LeadAutoConversionService.name);
  private config: AutoConversionConfig | null = null;

  constructor(
    @InjectRepository(LeadEntity)
    private readonly leadRepo: Repository<LeadEntity>,
    private readonly scoringService: LeadScoringService,
    private readonly customerFollowupService: CustomerFollowupService,
    private readonly notificationService: NotificationService,
  ) { }

  /**
   * 定时自动转化：每 10 分钟扫描高分线索
   */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async runAutoConversion(): Promise<void> {
    if (!this.config) {
      this.logger.debug('自动转化未配置，跳过');
      return;
    }
    try {
      const result = await this.convertHighScoreLeads(this.config);
      if (result.converted > 0) {
        this.logger.log(`定时自动转化完成: 转化=${result.converted}, 跳过=${result.skipped}`);
      }
    } catch (error) {
      this.logger.error(`定时自动转化异常: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  /**
   * 设置自动转化默认配置（供定时任务使用）
   */
  setAutoConversionConfig(config: AutoConversionConfig): void {
    this.config = config;
    this.logger.log(
      `自动转化配置已更新: 负责人=${config.defaultAssignee}, 阈值=${config.scoreThreshold}`,
    );
  }

  /**
   * 获取当前自动转化配置
   */
  getAutoConversionConfig(): AutoConversionConfig | null {
    return this.config;
  }

  /**
   * 转化高分线索：查找未分配的高分线索，自动创建跟进任务
   */
  async convertHighScoreLeads(config: AutoConversionConfig): Promise<ConversionResult> {
    const threshold = config.scoreThreshold ?? 70;
    const leads = await this.scoringService.findHighScoreLeads(threshold, 20);

    if (leads.length === 0) {
      return { converted: 0, skipped: 0, details: [] };
    }

    let converted = 0;
    let skipped = 0;
    const details: ConversionDetail[] = [];

    for (const lead of leads) {
      try {
        const result = await this.convertSingleLead(lead, config);
        converted++;
        details.push(result);
      } catch (error) {
        this.logger.error(`线索 ${lead.id} 自动转化失败: ${(error as Error).message}`);
        skipped++;
      }
    }

    if (config.notify !== false && converted > 0) {
      await this.sendConversionNotification(converted, config.defaultAssignee);
    }

    this.logger.log(`高分线索转化完成: 转化=${converted}, 跳过=${skipped}`);
    return { converted, skipped, details };
  }

  /**
   * 转化单条线索：创建跟进任务并更新状态
   *
   * 设计意图：
   *   原 follow-up.assign 已合并为 customer-followup.createTask，
   *   由于 createTask 必填 title 字段，此处根据线索信息自动生成任务标题。
   *   followUpChannel 字段在 customer-followup 实体中不存在，已忽略。
   */
  private async convertSingleLead(
    lead: LeadEntity,
    config: AutoConversionConfig,
  ): Promise<ConversionDetail> {
    const task = await this.customerFollowupService.createTask({
      leadId: lead.id,
      assignedTo: config.defaultAssignee,
      priority: config.priority || this.inferPriority(lead.score),
      title: `自动跟进：线索 ${lead.id.slice(0, 8)}`,
      description: `系统自动转化高分线索（评分 ${lead.score}，意图 ${lead.intent}）`,
    });

    lead.status = 'contacted';
    lead.assignedTo = config.defaultAssignee;
    await this.leadRepo.save(lead);

    this.logger.log(
      `线索自动转化: ${lead.id} → 负责人=${config.defaultAssignee}, 评分=${lead.score}`,
    );

    return {
      leadId: lead.id,
      score: lead.score,
      intent: lead.intent,
      followUpTaskId: task.id,
      assignedTo: config.defaultAssignee,
    };
  }

  /**
   * 根据评分推断优先级
   */
  private inferPriority(score: number): 'low' | 'medium' | 'high' | 'urgent' {
    if (score >= 90) return 'urgent';
    if (score >= 80) return 'high';
    if (score >= 70) return 'medium';
    return 'low';
  }

  /**
   * 发送转化通知
   */
  private async sendConversionNotification(count: number, assignee: string): Promise<void> {
    try {
      await this.notificationService.sendSystemAlert(
        '高分线索自动转化',
        `${count} 条高分线索已自动分配给 ${assignee}，请及时跟进`,
      );
    } catch (error) {
      this.logger.error(`发送转化通知失败: ${(error as Error).message}`);
    }
  }
}

/** 自动转化配置 */
export interface AutoConversionConfig {
  defaultAssignee: string;
  scoreThreshold?: number;
  followUpChannel?: 'private_message' | 'phone' | 'email' | 'wechat' | 'other';
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  notify?: boolean;
}

/** 转化结果 */
export interface ConversionResult {
  converted: number;
  skipped: number;
  details: ConversionDetail[];
}

/** 单条转化详情 */
export interface ConversionDetail {
  leadId: string;
  score: number;
  intent: string;
  followUpTaskId: string;
  assignedTo: string;
}
