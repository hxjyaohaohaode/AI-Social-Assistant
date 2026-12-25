import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LeadEntity, LeadSourceType } from '../lead.entity';
import { AutoLeadCaptureService } from './auto-lead-capture.service';
import { CustomerFollowupService } from '../../customer-followup/customer-followup.service';
import { NotificationService } from '../../notification/notification.service';

/**
 * 线索采集筛选条件（Task 19.1）。
 */
export interface LeadCollectFilter {
    /** 起始时间（含） */
    startTime?: Date;
    /** 截止时间（含） */
    endTime?: Date;
    /** 来源类型过滤 */
    sourceTypes?: LeadSourceType[];
    /** 关键词过滤（线索内容包含） */
    keyword?: string;
    /** 单次采集上限 */
    limit?: number;
}

/**
 * 线索采集结果（Task 19.1）。
 */
export interface LeadCollectResult {
    platform: string;
    collected: number;
    skipped: number;
    leadIds: string[];
}

/**
 * 线索自动分配结果（Task 19.3）。
 */
export interface LeadAssignResult {
    leadId: string;
    assignedTo: string;
    reason: string;
    region?: string;
    followupTaskId?: string;
}

/**
 * 线索统计结果（Task 19.3）。
 * 按状态/来源/分配人多维度聚合。
 */
export interface LeadStatistics {
    byStatus: Array<{ status: string; count: number }>;
    bySource: Array<{ source: string; count: number }>;
    bySourceType: Array<{ sourceType: string; count: number }>;
    byAssignee: Array<{ assignedTo: string; count: number }>;
    total: number;
}

/**
 * 线索采集与自动分配服务（Task 19.1 + 19.3）。
 *
 * 设计意图：
 *   1. collectLeadsFromPlatform：从指定平台采集线索。
 *      复用 AutoLeadCaptureService 的关键词意图分析与去重逻辑，
 *      但接口签名按 Task 19.1 规范设计（platform, filter），
 *      同时支持 userId 字段以归属到运营人员。
 *   2. assignLead：单条线索分配。支持三种分配策略：
 *      - 手动指定：userId 直接指定
 *      - 按负载均衡：选择当前活跃线索数最少且 < maxLoad 的销售人员
 *      - 按区域分配：region 字段非空时，优先分配给同区域销售人员
 *      分配成功后自动创建跟进任务并发送通知。
 *   3. getStatistics：按状态/来源/分配人聚合统计。
 *
 * 信息时效：截至 2026-07-18
 */
@Injectable()
export class LeadCollectionService {
    private readonly logger = new Logger(LeadCollectionService.name);

    /**
     * 中国主要省份/直辖市/自治区关键词表（用于区域识别）。
     * 设计意图：从线索 content 或 contactInfo 中提取地理标签，
     *           优先用于按区域分配销售人员（如"上海分部"对接"上海"线索）。
     * 数据来源：民政部 2024 年行政区划数据。
     */
    private static readonly REGION_KEYWORDS: string[] = [
        '北京', '上海', '广东', '深圳', '广州', '浙江', '杭州', '江苏', '南京', '苏州',
        '四川', '成都', '重庆', '湖北', '武汉', '湖南', '长沙', '陕西', '西安', '福建', '厦门', '福州',
        '山东', '青岛', '济南', '河南', '郑州', '河北', '石家庄', '天津', '辽宁', '大连', '沈阳',
        '黑龙江', '哈尔滨', '吉林', '长春', '广西', '南宁', '云南', '昆明', '贵州', '贵阳',
        '甘肃', '兰州', '新疆', '乌鲁木齐', '内蒙古', '呼和浩特', '海南', '海口', '三亚',
        '宁夏', '银川', '青海', '西宁', '西藏', '拉萨', '江西', '南昌', '安徽', '合肥', '山西', '太原',
    ];

    constructor(
        @InjectRepository(LeadEntity)
        private readonly leadRepo: Repository<LeadEntity>,
        private readonly captureService: AutoLeadCaptureService,
        @Optional()
        private readonly followupService?: CustomerFollowupService,
        @Optional()
        private readonly notificationService?: NotificationService,
    ) { }

    /**
     * Task 19.1: 从指定平台采集线索。
     *
     * 实现策略：
     *   - 接收原始互动数据（评论/私信/关注）
     *   - 复用 AutoLeadCaptureService.captureFromInteraction 的意图分析与去重
     *   - 采集后回填 userId 与 sourceType 字段
     *   - 返回采集数量与 leadId 列表
     *
     * 注意：本方法不直接调用平台 API（平台 API 由 collection 模块负责），
     * 而是接收已抓取的互动数据后做"线索化"处理。
     */
    async collectLeadsFromPlatform(
        platform: string,
        filter: LeadCollectFilter,
        interactions: Array<{
            platformUserId: string;
            contentId?: string;
            sourceType: LeadSourceType;
            content: string;
            contactInfo?: Record<string, string>;
        }>,
        userId?: string,
    ): Promise<LeadCollectResult> {
        const limit = Math.min(filter.limit ?? 200, 500);
        let collected = 0;
        let skipped = 0;
        const leadIds: string[] = [];

        for (const interaction of interactions.slice(0, limit)) {
            // 来源类型过滤
            if (filter.sourceTypes && !filter.sourceTypes.includes(interaction.sourceType)) {
                skipped++;
                continue;
            }
            // 关键词过滤
            if (filter.keyword && !interaction.content.includes(filter.keyword)) {
                skipped++;
                continue;
            }
            try {
                // 兼容 AutoLeadCaptureService 的 source 字段（'dm' 替代 'direct_message'）
                const legacySource = this.toLegacySource(interaction.sourceType);
                const lead = await this.captureService.captureFromInteraction({
                    platform,
                    platformUserId: interaction.platformUserId,
                    contentId: interaction.contentId,
                    source: legacySource,
                    content: interaction.content,
                    contactInfo: interaction.contactInfo,
                });
                if (!lead) {
                    skipped++;
                    continue;
                }
                // 回填 Task 19.1 新字段
                lead.userId = userId || null;
                lead.sourceType = interaction.sourceType;
                // Task 4.2 第 1 跳：内容来源归因显式落列（不再仅埋 metadata.sourceUrl），
                // 供转化事件按内容维度归因（conversion-tracking 透传 contentId）
                lead.contentId = interaction.contentId ?? null;
                await this.leadRepo.save(lead);
                leadIds.push(lead.id);
                collected++;
            } catch (error) {
                this.logger.error(`采集线索失败: ${(error as Error).message}`);
                skipped++;
            }
        }

        this.logger.log(
            `平台 ${platform} 线索采集完成: 采集=${collected}, 跳过=${skipped}, userId=${userId || '匿名'}`,
        );
        return { platform, collected, skipped, leadIds };
    }

    /**
     * Task 19.3: 自动分配线索给最合适的销售人员。
     *
     * 分配策略（按优先级）：
     *   1. 若指定 userId：直接分配
     *   2. 若启用 region 模式且能从线索中识别区域：优先分配给同区域销售人员
     *   3. 否则：按负载均衡选择当前活跃线索数最少且 < maxLoad 的销售人员
     *   4. 若都失败：保留原 assignedTo 或标记为 unassigned
     *
     * 分配完成后：
     *   - 自动创建一条跟进任务（pending 状态）关联到本 lead
     *   - 通过 NotificationService 推送 WebSocket 通知给被分配人
     *
     * 销售人员清单来源：从 leadRepo.assignedTo 字段聚合已有分配人员，
     * 这是为了避免引入 User 模块的循环依赖。生产环境应注入 UsersService 获取完整团队清单。
     */
    async assignLead(
        leadId: string,
        userId?: string,
        options?: {
            maxLoad?: number;
            candidateUserIds?: string[];
            assignByRegion?: boolean;
            regionAssigneeMap?: Record<string, string>;
        },
    ): Promise<LeadAssignResult> {
        const lead = await this.findLead(leadId);
        // 初始化为空串以满足 TypeScript definite assignment 检查
        // 空串在下方 if (!assignedTo) 中为 falsy，不影响策略 3 的兜底逻辑
        let assignedTo: string = '';
        let reason: string = '';
        let region: string | undefined;

        // 策略 1：手动指定
        if (userId) {
            assignedTo = userId;
            reason = '手动指定分配';
        } else {
            const candidates = options?.candidateUserIds || (await this.loadAssigneeCandidates());
            const maxLoad = options?.maxLoad ?? 20;

            // 策略 2：按区域分配
            if (options?.assignByRegion) {
                region = this.extractRegion(lead.content) ?? this.extractRegion(lead.contactInfo);
                if (region && options.regionAssigneeMap?.[region]) {
                    const regionAssignee = options.regionAssigneeMap[region];
                    // 校验该人员负载未达上限
                    const load = await this.getAssigneeLoad(regionAssignee);
                    if (load < maxLoad) {
                        assignedTo = regionAssignee;
                        reason = `按区域分配：识别到「${region}」线索，分配给对应区域销售`;
                    }
                }
            }

            // 策略 3：负载均衡兜底
            if (!assignedTo) {
                const picked = await this.pickLeastLoadedAssignee(candidates, maxLoad);
                if (!picked) {
                    // 兜底：保留原 assignedTo 或标记为 unassigned
                    assignedTo = lead.assignedTo || 'unassigned';
                    reason = '无可分配销售人员，标记为待分配';
                } else {
                    assignedTo = picked;
                    reason = region
                        ? `区域「${region}」无对应销售，按负载均衡自动分配`
                        : `按负载均衡自动分配（当前活跃线索 < ${maxLoad}）`;
                }
            }
        }

        lead.assignedTo = assignedTo;
        if (lead.status === 'new') {
            lead.status = 'contacted';
        }
        await this.leadRepo.save(lead);
        this.logger.log(`线索 ${leadId} 已分配给 ${assignedTo}: ${reason}`);

        // 分配后自动创建跟进任务 + 推送通知
        const followupTaskId = await this.autoCreateFollowupTask(lead, assignedTo, region);
        await this.notifyAssignee(lead, assignedTo, region);

        // Task 4.2 第 3 跳：分配决策显式消费评分——理由携带评分/分级依据，
        // autoCreateFollowupTask 的 grade→priority 映射即真正生效（grade 已由评分服务同步）
        reason = `${reason}；评分依据：score=${lead.score}（${lead.grade}级）`;

        return { leadId, assignedTo, reason, region, followupTaskId };
    }

    /**
     * 从文本中识别中国主要省份/城市关键词，返回首个匹配项。
     * 设计意图：用于按区域分配线索，支持"上海+杭州"等多区域命中场景中取首个。
     */
    private extractRegion(text?: string): string | undefined {
        if (!text) return undefined;
        for (const region of LeadCollectionService.REGION_KEYWORDS) {
            if (text.includes(region)) return region;
        }
        return undefined;
    }

    /**
     * 查询某销售人员当前活跃线索数（status in new/contacted/qualified）。
     */
    private async getAssigneeLoad(assignee: string): Promise<number> {
        const count = await this.leadRepo
            .createQueryBuilder('lead')
            .where('lead.assignedTo = :assignee', { assignee })
            .andWhere("lead.status IN ('new', 'contacted', 'qualified')")
            .getCount();
        return count;
    }

    /**
     * 分配线索后自动创建一条 pending 状态的跟进任务。
     *
     * 设计意图：
     *   - 调用 CustomerFollowupService.createTask，避免重复实现任务创建逻辑
     *   - 失败时仅记录日志不抛出，避免影响主分配流程（任务创建是副作用，不是主流程）
     *   - 优先级根据线索评分映射：A→urgent, B→high, C→medium, D→low
     *   - dueDate 默认为 24 小时后（次日同时段）
     */
    private async autoCreateFollowupTask(
        lead: LeadEntity,
        assignedTo: string,
        region?: string,
    ): Promise<string | undefined> {
        if (!this.followupService) {
            this.logger.warn('CustomerFollowupService 未注入，跳过自动创建跟进任务');
            return undefined;
        }
        try {
            const priorityMap: Record<string, 'urgent' | 'high' | 'medium' | 'low'> = {
                A: 'urgent',
                B: 'high',
                C: 'medium',
                D: 'low',
            };
            const dueDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
            const regionSuffix = region ? `（区域：${region}）` : '';
            const task = await this.followupService.createTask({
                leadId: lead.id,
                title: `跟进线索：${lead.content.slice(0, 40)}${lead.content.length > 40 ? '...' : ''}${regionSuffix}`,
                description: `线索来源：${lead.platform} / ${lead.source}\n线索内容：${lead.content}\n评分：${lead.score}（${lead.grade}级）`,
                dueDate: dueDate.toISOString(),
                priority: priorityMap[lead.grade] ?? 'medium',
                assignedTo,
            });
            this.logger.log(`线索 ${lead.id} 分配后自动创建跟进任务：${task.id}`);
            return task.id;
        } catch (error) {
            this.logger.error(
                `自动创建跟进任务失败：lead=${lead.id}, ${(error as Error).message}`,
            );
            return undefined;
        }
    }

    /**
     * 通过 WebSocket 推送通知给被分配的销售人员。
     * 失败时仅记录日志，不阻塞主流程。
     */
    private async notifyAssignee(
        lead: LeadEntity,
        assignedTo: string,
        region?: string,
    ): Promise<void> {
        if (!this.notificationService) {
            this.logger.warn('NotificationService 未注入，跳过分配通知');
            return;
        }
        if (!assignedTo || assignedTo === 'unassigned') return;
        try {
            await this.notificationService.create(
                assignedTo,
                'lead_assigned',
                '您有新的线索待跟进',
                `线索来源：${lead.platform}/${lead.source}${region ? `（区域：${region}）` : ''}`,
                {
                    leadId: lead.id,
                    platform: lead.platform,
                    score: lead.score,
                    grade: lead.grade,
                    region,
                },
            );
        } catch (error) {
            this.logger.error(`推送分配通知失败：${(error as Error).message}`);
        }
    }

    /**
     * Task 19.3: 按状态/来源/分配人聚合统计。
     */
    async getStatistics(days = 30): Promise<LeadStatistics> {
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - days);

        const [byStatus, bySource, bySourceType, byAssignee, total] = await Promise.all([
            this.groupCount('status', startDate),
            this.groupCount('source', startDate),
            this.groupCount('sourceType', startDate),
            this.groupCount('assignedTo', startDate),
            this.leadRepo
                .createQueryBuilder('lead')
                .where('lead.createdAt >= :startDate', { startDate })
                .getCount(),
        ]);

        return {
            byStatus: byStatus as Array<{ status: string; count: number }>,
            bySource: bySource as Array<{ source: string; count: number }>,
            bySourceType: bySourceType as Array<{ sourceType: string; count: number }>,
            byAssignee: byAssignee as Array<{ assignedTo: string; count: number }>,
            total,
        };
    }

    /**
     * 加载候选销售人员清单。
     * 设计意图：从已分配线索中聚合 distinct assignedTo，避免依赖 User 模块。
     */
    private async loadAssigneeCandidates(): Promise<string[]> {
        const rows = await this.leadRepo
            .createQueryBuilder('lead')
            .select('DISTINCT lead.assignedTo', 'assignedTo')
            .where('lead.assignedTo IS NOT NULL')
            .andWhere("lead.assignedTo != 'unassigned'")
            .getRawMany<{ assignedTo: string }>();
        return rows.map((r) => r.assignedTo).filter((v): v is string => !!v);
    }

    /**
     * 选择当前活跃线索数最少且未达 maxLoad 的分配人。
     * 设计意图：简单负载均衡，避免单人线索堆积。
     */
    private async pickLeastLoadedAssignee(
        candidates: string[],
        maxLoad: number,
    ): Promise<string | null> {
        if (candidates.length === 0) return null;
        const loads = await this.leadRepo
            .createQueryBuilder('lead')
            .select('lead.assignedTo', 'assignedTo')
            .addSelect('COUNT(*)', 'count')
            .where('lead.assignedTo IN (:...candidates)', { candidates })
            .andWhere("lead.status IN ('new', 'contacted', 'qualified')")
            .groupBy('lead.assignedTo')
            .getRawMany<{ assignedTo: string; count: string }>();

        const loadMap = new Map<string, number>();
        for (const row of loads) {
            loadMap.set(row.assignedTo, Number(row.count) || 0);
        }
        // 排序：负载升序，未在 loadMap 中的候选人视为 0 负载
        const sorted = [...candidates].sort((a, b) => {
            const la = loadMap.get(a) ?? 0;
            const lb = loadMap.get(b) ?? 0;
            return la - lb;
        });
        for (const candidate of sorted) {
            const load = loadMap.get(candidate) ?? 0;
            if (load < maxLoad) return candidate;
        }
        return null;
    }

    /**
     * 通用分组计数辅助方法。
     * 返回 Record<string, string | number> 以兼容动态字段名，
     * 调用方按需断言为具体的 { fieldName: string; count: number } 结构。
     */
    private async groupCount(
        field: 'status' | 'source' | 'sourceType' | 'assignedTo',
        startDate: Date,
    ): Promise<Array<Record<string, string | number>>> {
        const rows = await this.leadRepo
            .createQueryBuilder('lead')
            .select(`lead.${field}`, field)
            .addSelect('COUNT(*)', 'count')
            .where('lead.createdAt >= :startDate', { startDate })
            .groupBy(`lead.${field}`)
            .orderBy('count', 'DESC')
            .getRawMany<Record<string, string>>();
        return rows.map((r) => ({
            [field]: (r[field] ?? '(未设置)') as string,
            count: Number(r.count) || 0,
        }));
    }

    /**
     * Task 19.1 新版 sourceType 与旧版 source 字段值映射。
     * 兼容 AutoLeadCaptureService 现有逻辑。
     * 'follow' 在旧版 source 字段中不存在，映射为 'profile'（最接近的语义）。
     */
    private toLegacySource(sourceType: LeadSourceType): 'comment' | 'dm' | 'form' | 'profile' {
        switch (sourceType) {
            case 'direct_message':
                return 'dm';
            case 'follow':
                return 'profile';
            default:
                return sourceType;
        }
    }

    private async findLead(id: string): Promise<LeadEntity> {
        const lead = await this.leadRepo.findOne({ where: { id } });
        if (!lead) throw new NotFoundException(`线索不存在: ${id}`);
        return lead;
    }
}
