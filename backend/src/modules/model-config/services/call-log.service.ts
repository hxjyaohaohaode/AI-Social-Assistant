/**
 * 模型调用日志服务
 *
 * 设计意图：
 *   管理 ModelCallLogEntity 的创建和查询。每次 AI 调用后，
 *   LLMRouterService 或其他调用方可通过本服务持久化调用日志。
 *   支持按 Provider、模型、任务类型、用户、日期范围、状态等条件查询。
 *
 * 信息时效：截至 2026-07-15
 */
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, FindOptionsWhere } from 'typeorm';
import { ModelCallLogEntity, CallStatus, CallParameters } from '../entities/model-call-log.entity';

/** 创建日志条目的输入 */
export interface CreateLogInput {
  provider: string;
  model: string;
  taskType: string;
  userId?: string;
  parameters: CallParameters;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  duration: number;
  cost: number;
  status: CallStatus;
  errorMessage?: string;
  requestId?: string;
}

/** 日志查询过滤器 */
export interface LogFilter {
  startDate?: Date;
  endDate?: Date;
  provider?: string;
  model?: string;
  taskType?: string;
  userId?: string;
  status?: CallStatus;
  page?: number;
  limit?: number;
}

/** 日志统计 */
export interface LogStatistics {
  totalCalls: number;
  successCount: number;
  failedCount: number;
  timeoutCount: number;
  totalCost: number;
  totalTokens: number;
  avgDuration: number;
}

@Injectable()
export class CallLogService {
  private readonly logger = new Logger(CallLogService.name);

  constructor(
    @InjectRepository(ModelCallLogEntity)
    private readonly repo: Repository<ModelCallLogEntity>,
  ) {}

  /** 创建调用日志 */
  async createLog(input: CreateLogInput): Promise<ModelCallLogEntity> {
    try {
      const entity = this.repo.create({
        provider: input.provider,
        model: input.model,
        taskType: input.taskType,
        userId: input.userId,
        parameters: input.parameters,
        promptTokens: input.promptTokens,
        completionTokens: input.completionTokens,
        totalTokens: input.totalTokens,
        duration: input.duration,
        cost: input.cost,
        status: input.status,
        errorMessage: input.errorMessage,
        requestId: input.requestId,
      });
      return await this.repo.save(entity);
    } catch (error) {
      this.logger.error(`创建调用日志失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 根据 ID 查询日志 */
  async findById(id: string): Promise<ModelCallLogEntity> {
    try {
      const entity = await this.repo.findOne({ where: { id } });
      if (!entity) {
        throw new NotFoundException(`调用日志 ${id} 不存在`);
      }
      return entity;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询日志失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 按条件分页查询日志 */
  async findWithFilters(filter: LogFilter): Promise<{ items: ModelCallLogEntity[]; total: number }> {
    try {
      const page = filter.page || 1;
      const limit = Math.min(filter.limit || 20, 100);
      const skip = (page - 1) * limit;

      const where: FindOptionsWhere<ModelCallLogEntity> = {};
      if (filter.provider) where.provider = filter.provider;
      if (filter.model) where.model = filter.model;
      if (filter.taskType) where.taskType = filter.taskType;
      if (filter.userId) where.userId = filter.userId;
      if (filter.status) where.status = filter.status;
      if (filter.startDate && filter.endDate) {
        where.createdAt = Between(filter.startDate, filter.endDate);
      }

      const [items, total] = await this.repo.findAndCount({
        where,
        skip,
        take: limit,
        order: { createdAt: 'DESC' },
      });

      return { items, total };
    } catch (error) {
      this.logger.error(`查询日志列表失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 获取指定时间范围内的统计信息 */
  async getStatistics(startDate: Date, endDate: Date): Promise<LogStatistics> {
    try {
      const result = await this.repo
        .createQueryBuilder('log')
        .select([
          'COUNT(*) as totalCalls',
          `SUM(CASE WHEN log.status = 'success' THEN 1 ELSE 0 END) as successCount`,
          `SUM(CASE WHEN log.status = 'failed' THEN 1 ELSE 0 END) as failedCount`,
          `SUM(CASE WHEN log.status = 'timeout' THEN 1 ELSE 0 END) as timeoutCount`,
          'COALESCE(SUM(log.cost), 0) as totalCost',
          'COALESCE(SUM(log.total_tokens), 0) as totalTokens',
          'COALESCE(AVG(log.duration), 0) as avgDuration',
        ])
        .where('log.created_at BETWEEN :start AND :end', { start: startDate, end: endDate })
        .getRawOne<{ 
          totalCalls: string; successCount: string; failedCount: string; 
          timeoutCount: string; totalCost: string; totalTokens: string; avgDuration: string 
        }>();

      return {
        totalCalls: Number(result?.totalCalls || 0),
        successCount: Number(result?.successCount || 0),
        failedCount: Number(result?.failedCount || 0),
        timeoutCount: Number(result?.timeoutCount || 0),
        totalCost: Number(result?.totalCost || 0),
        totalTokens: Number(result?.totalTokens || 0),
        avgDuration: Math.round(Number(result?.avgDuration || 0)),
      };
    } catch (error) {
      this.logger.error(`获取日志统计失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 清理指定日期之前的日志 */
  async cleanOldLogs(beforeDate: Date): Promise<number> {
    try {
      const result = await this.repo
        .createQueryBuilder()
        .delete()
        .from(ModelCallLogEntity)
        .where('created_at < :before', { before: beforeDate })
        .execute();
      this.logger.log(`已清理 ${result.affected} 条历史日志`);
      return result.affected || 0;
    } catch (error) {
      this.logger.error(`清理历史日志失败: ${(error as Error).message}`);
      throw error;
    }
  }
}
