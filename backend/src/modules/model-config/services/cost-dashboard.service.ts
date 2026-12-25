/**
 * 成本看板服务
 *
 * 设计意图：
 *   聚合 ModelCallLogEntity 的数据，提供多维度的成本分析：
 *   - 总览看板：总成本、总调用数、平均成本、成功率
 *   - 按模型分解：每个模型的成本和调用次数
 *   - 按任务类型分解：每种任务类型的成本
 *   - 按用户分解：每个用户的成本
 *   - 按日趋势：每日成本变化
 *
 *   所有金额单位为元，精度 6 位小数。
 *
 * 信息时效：截至 2026-07-15
 */
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModelCallLogEntity } from '../entities/model-call-log.entity';

/** 看板总览 */
export interface DashboardSummary {
    totalCost: number;
    totalCalls: number;
    successCalls: number;
    failedCalls: number;
    avgCostPerCall: number;
    avgDuration: number;
    successRate: number;
    totalTokens: number;
}

/** 成本分解项 */
export interface CostBreakdown {
    name: string;
    totalCost: number;
    totalCalls: number;
    totalTokens: number;
    percentage: number;
}

/** 每日成本 */
export interface DailyCost {
    date: string;
    totalCost: number;
    totalCalls: number;
}

/** 原始聚合结果（PostgreSQL 聚合 SUM/AVG 返回字符串类型，需显式转换为 number） */
interface RawAggResult {
    totalCost: string;
    totalCalls: string;
    successCalls: string;
    failedCalls: string;
    avgDuration: string;
    totalTokens: string;
}

@Injectable()
export class CostDashboardService {
    private readonly logger = new Logger(CostDashboardService.name);

    constructor(
        @InjectRepository(ModelCallLogEntity)
        private readonly repo: Repository<ModelCallLogEntity>,
    ) { }

    /** 获取成本看板总览 */
    async getDashboard(startDate: Date, endDate: Date): Promise<DashboardSummary> {
        try {
            const result = await this.repo
                .createQueryBuilder('log')
                .select([
                    'COALESCE(SUM(log.cost), 0) as totalCost',
                    'COUNT(*) as totalCalls',
                    `SUM(CASE WHEN log.status = 'success' THEN 1 ELSE 0 END) as successCalls`,
                    `SUM(CASE WHEN log.status != 'success' THEN 1 ELSE 0 END) as failedCalls`,
                    'COALESCE(AVG(log.duration), 0) as avgDuration',
                    'COALESCE(SUM(log.total_tokens), 0) as totalTokens',
                ])
                .where('log.created_at BETWEEN :start AND :end', { start: startDate, end: endDate })
                .getRawOne<RawAggResult>();

            const totalCalls = Number(result?.totalCalls || 0);
            const totalCost = Number(result?.totalCost || 0);
            const successCalls = Number(result?.successCalls || 0);

            return {
                totalCost,
                totalCalls,
                successCalls,
                failedCalls: Number(result?.failedCalls || 0),
                avgCostPerCall: totalCalls > 0 ? Math.round((totalCost / totalCalls) * 1000000) / 1000000 : 0,
                avgDuration: Math.round(Number(result?.avgDuration || 0)),
                successRate: totalCalls > 0 ? Math.round((successCalls / totalCalls) * 10000) / 100 : 0,
                totalTokens: Number(result?.totalTokens || 0),
            };
        } catch (error) {
            this.logger.error(`获取成本看板失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /** 按模型分解成本 */
    async getCostByModel(startDate: Date, endDate: Date): Promise<CostBreakdown[]> {
        try {
            const results = await this.repo
                .createQueryBuilder('log')
                .select([
                    'log.model as name',
                    'COALESCE(SUM(log.cost), 0) as totalCost',
                    'COUNT(*) as totalCalls',
                    'COALESCE(SUM(log.total_tokens), 0) as totalTokens',
                ])
                .where('log.created_at BETWEEN :start AND :end', { start: startDate, end: endDate })
                .groupBy('log.model')
                .orderBy('totalCost', 'DESC')
                .getRawMany<{ name: string; totalCost: string; totalCalls: string; totalTokens: string }>();

            return this.toBreakdownList(results);
        } catch (error) {
            this.logger.error(`按模型分解成本失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /** 按任务类型分解成本 */
    async getCostByTaskType(startDate: Date, endDate: Date): Promise<CostBreakdown[]> {
        try {
            const results = await this.repo
                .createQueryBuilder('log')
                .select([
                    'log.task_type as name',
                    'COALESCE(SUM(log.cost), 0) as totalCost',
                    'COUNT(*) as totalCalls',
                    'COALESCE(SUM(log.total_tokens), 0) as totalTokens',
                ])
                .where('log.created_at BETWEEN :start AND :end', { start: startDate, end: endDate })
                .groupBy('log.task_type')
                .orderBy('totalCost', 'DESC')
                .getRawMany<{ name: string; totalCost: string; totalCalls: string; totalTokens: string }>();

            return this.toBreakdownList(results);
        } catch (error) {
            this.logger.error(`按任务类型分解成本失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /** 按用户分解成本 */
    async getCostByUser(startDate: Date, endDate: Date): Promise<CostBreakdown[]> {
        try {
            const results = await this.repo
                .createQueryBuilder('log')
                .select([
                    'COALESCE(log.user_id, \'anonymous\') as name',
                    'COALESCE(SUM(log.cost), 0) as totalCost',
                    'COUNT(*) as totalCalls',
                    'COALESCE(SUM(log.total_tokens), 0) as totalTokens',
                ])
                .where('log.created_at BETWEEN :start AND :end', { start: startDate, end: endDate })
                .groupBy('log.user_id')
                .orderBy('totalCost', 'DESC')
                .getRawMany<{ name: string; totalCost: string; totalCalls: string; totalTokens: string }>();

            return this.toBreakdownList(results);
        } catch (error) {
            this.logger.error(`按用户分解成本失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /** 获取每日成本趋势 */
    async getDailyCost(startDate: Date, endDate: Date): Promise<DailyCost[]> {
        try {
            const results = await this.repo
                .createQueryBuilder('log')
                .select([
                    'DATE(log.created_at) as date',
                    'COALESCE(SUM(log.cost), 0) as totalCost',
                    'COUNT(*) as totalCalls',
                ])
                .where('log.created_at BETWEEN :start AND :end', { start: startDate, end: endDate })
                .groupBy('DATE(log.created_at)')
                .orderBy('date', 'ASC')
                .getRawMany<{ date: string; totalCost: string; totalCalls: string }>();

            return results.map((r) => ({
                date: r.date,
                totalCost: Number(r.totalCost),
                totalCalls: Number(r.totalCalls),
            }));
        } catch (error) {
            this.logger.error(`获取每日成本趋势失败: ${(error as Error).message}`);
            throw error;
        }
    }

    /** 将原始聚合结果转换为分解列表（含百分比） */
    private toBreakdownList(
        results: { name: string; totalCost: string; totalCalls: string; totalTokens: string }[],
    ): CostBreakdown[] {
        const totalCost = results.reduce(
            (sum, r) => sum + Number(r.totalCost),
            0,
        );
        return results.map((r) => {
            const cost = Number(r.totalCost);
            return {
                name: r.name,
                totalCost: cost,
                totalCalls: Number(r.totalCalls),
                totalTokens: Number(r.totalTokens),
                percentage: totalCost > 0 ? Math.round((cost / totalCost) * 10000) / 100 : 0,
            };
        });
    }
}
