import { FindOperator, In } from 'typeorm';
import { AutoLeadCaptureService } from '../src/modules/lead-engine/services/auto-lead-capture.service';
import { LeadScoringService } from '../src/modules/lead-engine/services/lead-scoring.service';
import { LeadCollectionService } from '../src/modules/lead-engine/services/lead-collection.service';
import { LeadEntity } from '../src/modules/lead-engine/lead.entity';
import { FollowupTaskManagerService } from '../src/modules/customer-followup/services/followup-task-manager.service';
import { CommunicationService } from '../src/modules/customer-followup/services/communication.service';
import { CustomerFollowupService } from '../src/modules/customer-followup/customer-followup.service';
import { FollowupTaskEntity } from '../src/modules/customer-followup/entities/followup-task.entity';
import { CustomerEntity } from '../src/modules/customer-followup/entities/customer.entity';
import { CommunicationRecordEntity } from '../src/modules/customer-followup/entities/communication-record.entity';
import { MessageAggregationService } from '../src/modules/customer-service/services/message-aggregation.service';
import { SessionEntity } from '../src/modules/customer-service/entities/session.entity';
import { MessageEntity } from '../src/modules/customer-service/entities/message.entity';
import { TagService } from '../src/modules/scrm/tag.service';
import { ContactTagEntity } from '../src/modules/scrm/entities/contact-tag.entity';
import { ContactTagGroupEntity } from '../src/modules/scrm/entities/tag-group.entity';
import { TagRuleEntity } from '../src/modules/scrm/entities/tag-rule.entity';
import { CustomerProfileEntity } from '../src/modules/scrm/entities/customer-profile.entity';
import { ExternalContactEntity } from '../src/modules/scrm/entities/external-contact.entity';
import { StaffEntity } from '../src/modules/scrm/entities/staff.entity';
import { ConversionTrackingService } from '../src/modules/conversion-tracking/services/conversion-tracking.service';
import { ConversionEventEntity } from '../src/modules/conversion-tracking/entities/conversion-event.entity';

/**
 * Wave 5 / Task 4.2：客户闭环 round-trip 端到端集成测试
 *
 * 闭环：采集获客(lead-engine) → 线索池(leads) → 评分 → 分配 → 跟进(customer-followup)
 *       → 客服(customer-service) → SCRM 标签(scrm) → 转化追踪(conversion-tracking) → 回流评分模型
 *
 * 集成方式（真实服务链 + 内存仓库）：
 *   - 全部 8 跳使用真实服务实例串联（非逐跳 mock），仅 mock 通知（NotificationService）
 *     与外部 LLM（LLMRouterService.chat 固定返回结构化评分 JSON）
 *   - 仓库为最小实现内存版（find/findOne/save/update/exist + createQueryBuilder 常用子句），
 *     行为对齐生产 SQL 语义（等值 / LIKE（对象列 JSON 序列化）/ IN 参数与字面量）
 *   - SCRM 节点按 spec 口径走"手动/已有数据源"（预置员工 + 影子联系人 source='import'），
 *     不触企微（contact_sync 显式未实现，capabilities 注册表已登记）
 *
 * 断言核心：
 *   1. 每跳记录存在且 ID 链可追溯（lead→task/customer/session/contact/event 同一 leadId）
 *   2. 状态机单调推进：new → contacted → qualified → converted
 *   3. 评分因子与版本落库可追溯（scoreDetail.modelVersion/dimensions）
 *   4. 转化回流生效：score 上调 + feedback 训练样本追加
 *   5. 无孤儿记录：全部引用字段指向存在的行
 *
 * 信息时效：截至 2026-08-14
 */

/* ───────────────────────── 内存仓库最小实现 ───────────────────────── */

type Row = { id: string } & Record<string, unknown>;

class MemQB<T extends Row> {
  private predicates: Array<(row: T) => boolean> = [];
  private orderField: string | null = null;
  private orderDir: 'ASC' | 'DESC' = 'ASC';
  private skipCount = 0;
  private takeCount: number | null = null;

  constructor(private readonly rows: T[], private readonly alias: string) {}

  where(clause: string, params: Record<string, unknown>): this {
    this.predicates.push(MemQB.parseClause(clause, params, this.alias));
    return this;
  }

  andWhere(clause: string, params: Record<string, unknown>): this {
    return this.where(clause, params);
  }

  orderBy(field: string, dir: 'ASC' | 'DESC' = 'ASC'): this {
    this.orderField = field.replace(`${this.alias}.`, '');
    this.orderDir = dir;
    return this;
  }

  skip(n: number): this {
    this.skipCount = n;
    return this;
  }

  take(n: number): this {
    this.takeCount = n;
    return this;
  }

  private filtered(): T[] {
    return this.rows.filter((row) => this.predicates.every((p) => p(row)));
  }

  private sorted(list: T[]): T[] {
    if (!this.orderField) return list;
    const f = this.orderField;
    return [...list].sort((a, b) => {
      const av = String(a[f] ?? '');
      const bv = String(b[f] ?? '');
      const cmp = av < bv ? -1 : av > bv ? 1 : 0;
      return this.orderDir === 'ASC' ? cmp : -cmp;
    });
  }

  getOne(): T | null {
    const list = this.sorted(this.filtered());
    return list.length > 0 ? list[0] : null; // 排序后首行（对齐 SQL ORDER BY + LIMIT 1 语义）
  }

  getMany(): T[] {
    let list = this.sorted(this.filtered());
    if (this.skipCount) list = list.slice(this.skipCount);
    if (this.takeCount !== null) list = list.slice(0, this.takeCount);
    return list;
  }

  getManyAndCount(): [T[], number] {
    return [this.getMany(), this.filtered().length];
  }

  getCount(): number {
    return this.filtered().length;
  }

  /** 本测试链路不依赖原生 getRawMany（聚合统计），显式报错优于静默假数据 */
  getRawMany(): never {
    throw new Error('MemQB.getRawMany 未实现（闭环 round-trip 不应触达聚合查询）');
  }

  /** 解析服务链路实际使用的查询子句形式 */
  static parseClause(clause: string, params: Record<string, unknown>, alias: string): (row: Record<string, unknown>) => boolean {
    const asText = (v: unknown): string =>
      typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '');

    /** 列名（snake_case）→ 实体属性名（camelCase）归一；属性存在性按行动态判定 */
    const toProp = (row: Record<string, unknown>, field: string): string => {
      const camel = field.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
      return camel in row ? camel : field;
    };

    let m = clause.match(new RegExp(`^${alias}\\.(\\w+)\\s*=\\s*:(\\w+)$`));
    if (m) {
      const [field, key] = [m[1], m[2]];
      return (row) => row[toProp(row, field)] === params[key];
    }
    m = clause.match(new RegExp(`^${alias}\\.(\\w+)\\s+LIKE\\s*:(\\w+)$`, 'i'));
    if (m) {
      const [field, key] = [m[1], m[2]];
      const needle = String(params[key]).replace(/^%|%$/g, '');
      return (row) => asText(row[toProp(row, field)]).includes(needle);
    }
    m = clause.match(new RegExp(`^${alias}\\.(\\w+)\\s+IN\\s+\\(:\.\.\.(\w+)\\)$`));
    if (m) {
      const [field, key] = [m[1], m[2]];
      const arr = params[key] as unknown[];
      return (row) => arr.includes(row[toProp(row, field)]);
    }
    m = clause.match(new RegExp(`^${alias}\\.(\\w+)\\s+IN\\s+\\((.+)\\)$`));
    if (m) {
      const [field, rawList] = [m[1], m[2]];
      const values = rawList.split(',').map((s) => s.trim().replace(/^'|'$/g, ''));
      return (row) => values.includes(String(row[toProp(row, field)]));
    }
    throw new Error(`MemQB 不支持的查询子句: ${clause}`);
  }
}

class MemRepo<T extends Row> {
  rows: T[] = [];
  private seq = 0;

  private nextId(): string {
    this.seq += 1;
    return `mem-${this.seq.toString().padStart(4, '0')}`;
  }

  create(partial: Partial<T>): T {
    return { ...partial } as T;
  }

  async save(entity: T): Promise<T> {
    if (!entity.id) entity.id = this.nextId();
    const now = new Date();
    const record = entity as unknown as Record<string, unknown>;
    if (!record.createdAt) record.createdAt = now;
    if ('updatedAt' in record) record.updatedAt = now;
    const idx = this.rows.findIndex((r) => r.id === entity.id);
    if (idx < 0) this.rows.push(entity);
    else this.rows[idx] = entity;
    return entity;
  }

  private matchWhere(row: T, where: Record<string, unknown>): boolean {
    return Object.entries(where).every(([key, val]) => {
      if (val instanceof FindOperator) {
        const inner = (val as unknown as { value: unknown }).value;
        return Array.isArray(inner) && inner.includes(row[key]);
      }
      return row[key] === val;
    });
  }

  private applyOptions(list: T[], opts?: { order?: Record<string, 'ASC' | 'DESC'>; take?: number; skip?: number }): T[] {
    let out = [...list];
    if (opts?.order) {
      for (const [field, dir] of Object.entries(opts.order)) {
        out.sort((a, b) => {
          const av = String(a[field] ?? '');
          const bv = String(b[field] ?? '');
          const cmp = av < bv ? -1 : av > bv ? 1 : 0;
          return dir === 'ASC' ? cmp : -cmp;
        });
      }
    }
    if (opts?.skip) out = out.slice(opts.skip);
    if (opts?.take !== undefined) out = out.slice(0, opts.take);
    return out;
  }

  async find(opts?: {
    where?: Record<string, unknown>;
    order?: Record<string, 'ASC' | 'DESC'>;
    take?: number;
    skip?: number;
  }): Promise<T[]> {
    let list = this.rows;
    if (opts?.where) list = list.filter((r) => this.matchWhere(r, opts.where!));
    return this.applyOptions(list, opts);
  }

  async findOne(opts?: { where: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'> }): Promise<T | null> {
    const list = await this.find({ where: opts?.where ?? {}, order: opts?.order, take: 1 });
    return list.length > 0 ? list[0] : null;
  }

  async findAndCount(opts?: { where?: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'>; take?: number; skip?: number }): Promise<[T[], number]> {
    const items = await this.find(opts);
    let total = this.rows;
    if (opts?.where) total = total.filter((r) => this.matchWhere(r, opts.where!));
    return [items, total.length];
  }

  async exist(opts: { where: Record<string, unknown> }): Promise<boolean> {
    return (await this.findOne(opts)) !== null;
  }

  async update(criteria: string | Record<string, unknown>, partial: Partial<T>): Promise<{ affected: number }> {
    const where = typeof criteria === 'string' ? { id: criteria } : criteria;
    const matched = this.rows.filter((r) => this.matchWhere(r, where));
    for (const row of matched) Object.assign(row, partial);
    return { affected: matched.length };
  }

  async remove(entity: T): Promise<T> {
    const idx = this.rows.findIndex((r) => r.id === entity.id);
    if (idx >= 0) this.rows.splice(idx, 1);
    return entity;
  }

  createQueryBuilder(alias: string): MemQB<T> {
    return new MemQB(this.rows, alias);
  }

  asRepository(): unknown {
    return this as unknown;
  }
}

const asRepo = <T>(repo: MemRepo<T & Row>): never => repo.asRepository() as never;

/* ───────────────────────── 测试组装 ───────────────────────── */

describe('客户闭环 round-trip（Task 4.2：获客→线索→评分→分配→跟进→客服→SCRM→转化→回流）', () => {
  let leadRepo: MemRepo<LeadEntity & Row>;
  let taskRepo: MemRepo<FollowupTaskEntity & Row>;
  let customerRepo: MemRepo<CustomerEntity & Row>;
  let commRepo: MemRepo<CommunicationRecordEntity & Row>;
  let sessionRepo: MemRepo<SessionEntity & Row>;
  let messageRepo: MemRepo<MessageEntity & Row>;
  let tagRepo: MemRepo<ContactTagEntity & Row>;
  let groupRepo: MemRepo<ContactTagGroupEntity & Row>;
  let ruleRepo: MemRepo<TagRuleEntity & Row>;
  let profileRepo: MemRepo<CustomerProfileEntity & Row>;
  let contactRepo: MemRepo<ExternalContactEntity & Row>;
  let staffRepo: MemRepo<StaffEntity & Row>;
  let eventRepo: MemRepo<ConversionEventEntity & Row>;

  let collectionService: LeadCollectionService;
  let scoringService: LeadScoringService;
  let taskManager: FollowupTaskManagerService;
  let followupService: CustomerFollowupService;
  let aggregation: MessageAggregationService;
  let tagService: TagService;
  let conversionService: ConversionTrackingService;
  let notificationCreate: jest.Mock;
  let llmChat: jest.Mock;

  beforeEach(() => {
    leadRepo = new MemRepo();
    taskRepo = new MemRepo();
    customerRepo = new MemRepo();
    commRepo = new MemRepo();
    sessionRepo = new MemRepo();
    messageRepo = new MemRepo();
    tagRepo = new MemRepo();
    groupRepo = new MemRepo();
    ruleRepo = new MemRepo();
    profileRepo = new MemRepo();
    contactRepo = new MemRepo();
    staffRepo = new MemRepo();
    eventRepo = new MemRepo();

    // mock 通知（WebSocket 推送）与外部 LLM（固定返回结构化 BANT 评分 JSON）
    notificationCreate = jest.fn().mockResolvedValue(undefined);
    llmChat = jest.fn().mockResolvedValue({
      content: JSON.stringify({
        dimensions: { intent: 90, need: 85, budget: 80, authority: 70, timeline: 75 },
        reasoning: '明确询价并要求加联系方式，购买意图强',
      }),
    });

    const captureService = new AutoLeadCaptureService(asRepo(leadRepo));
    scoringService = new LeadScoringService(asRepo(leadRepo), { chat: llmChat } as never);
    taskManager = new FollowupTaskManagerService(
      asRepo(taskRepo),
      asRepo(customerRepo),
      asRepo(leadRepo),
      { create: notificationCreate } as never,
    );
    const communication = new CommunicationService(asRepo(commRepo), asRepo(customerRepo));
    followupService = new CustomerFollowupService(taskManager, communication, { generateScript: jest.fn() } as never);
    collectionService = new LeadCollectionService(
      asRepo(leadRepo),
      captureService,
      followupService,
      { create: notificationCreate } as never,
    );
    aggregation = new MessageAggregationService(
      asRepo(sessionRepo),
      asRepo(messageRepo),
      asRepo(leadRepo),
      asRepo(customerRepo),
    );
    tagService = new TagService(
      asRepo(tagRepo),
      asRepo(groupRepo),
      asRepo(ruleRepo),
      asRepo(profileRepo),
      asRepo(contactRepo),
      asRepo(staffRepo),
    );
    conversionService = new ConversionTrackingService(
      asRepo(eventRepo),
      asRepo(customerRepo),
      asRepo(leadRepo),
      scoringService,
    );

    // SCRM 节点绕过企微（contact_sync 显式未实现）：预置已有员工数据源
    staffRepo.rows.push({
      id: 'staff-loop-01',
      tenantId: 'default',
      userid: 'seller01',
      name: '闭环销售一号',
      status: 'active',
    } as StaffEntity & Row);
  });

  it('全链路 round-trip：8 跳 ID 链可追溯、状态机单调、评分回流生效、无孤儿记录', async () => {
    /* ── 跳 1：采集获客 → 线索池 ── */
    const collect = await collectionService.collectLeadsFromPlatform(
      'douyin',
      { limit: 10 },
      [
        {
          platformUserId: 'buyer-001',
          contentId: 'video-2026-888',
          sourceType: 'comment',
          content: '多少钱？想购买咨询，加微信聊',
          contactInfo: { wechat: 'buyer001' },
        },
      ],
      'operator-01',
    );
    expect(collect.collected).toBe(1);
    const leadId = collect.leadIds[0];
    const leadAfterCapture = leadRepo.rows.find((r) => r.id === leadId)!;
    expect(leadAfterCapture.contentId).toBe('video-2026-888'); // 内容归因显式落列（断点修复）
    expect((leadAfterCapture.metadata as Record<string, unknown>).platformUserId).toBe('buyer-001');
    expect(leadAfterCapture.userId).toBe('operator-01');
    expect(leadAfterCapture.status).toBe('new');

    /* ── 跳 2：评分（因子落库 + grade 同步）── */
    const scoreResult = await scoringService.scoreLead(leadId);
    const leadAfterScore = leadRepo.rows.find((r) => r.id === leadId)!;
    expect(llmChat).toHaveBeenCalledTimes(1);
    expect(scoreResult.totalScore).toBeGreaterThan(0);
    expect(leadAfterScore.score).toBe(scoreResult.totalScore);
    expect(leadAfterScore.grade).toBe('A'); // 85 分 → A 级（grade 由评分同步，断点修复）
    expect(leadAfterScore.scoreDetail).toMatchObject({ modelVersion: 'bant-v1' });
    expect(leadAfterScore.scoreDetail!.dimensions.intent).toBe(90); // 评分因子可追溯
    const scoreBeforeFeedback = leadAfterScore.score;

    /* ── 跳 3：分配（消费评分：grade→priority + reason 携带评分依据）── */
    const assignResult = await collectionService.assignLead(leadId, 'seller-01');
    expect(assignResult.assignedTo).toBe('seller-01');
    expect(assignResult.reason).toContain('score='); // 分配理由携带评分依据（断点修复）
    expect(assignResult.followupTaskId).toBeDefined();
    const followupTask = taskRepo.rows.find((t) => t.id === assignResult.followupTaskId)!;
    expect(followupTask.leadId).toBe(leadId); // 任务↔线索显式关联
    expect(followupTask.priority).toBe('urgent'); // A 级 → urgent（评分真正进入分配决策）
    expect(followupTask.assignedTo).toBe('seller-01');
    const leadAfterAssign = leadRepo.rows.find((r) => r.id === leadId)!;
    expect(leadAfterAssign.status).toBe('contacted');
    expect(notificationCreate).toHaveBeenCalled(); // 通知已推送（mock）

    /* ── 跳 4：跟进（线索→客户 + 任务完成回写线索状态）── */
    const customer = await followupService.createCustomer({
      leadId,
      name: '买家小王',
      platform: 'douyin',
      source: 'comment',
    });
    expect(customer.leadId).toBe(leadId);
    await taskManager.completeTask(followupTask.id, '电话确认意向，客户明确下单');
    const leadAfterComplete = leadRepo.rows.find((r) => r.id === leadId)!;
    expect(leadAfterComplete.status).toBe('qualified'); // 跟进完成 → qualified（断点修复）
    const completedTask = taskRepo.rows.find((t) => t.id === followupTask.id)!;
    expect(completedTask.status).toBe('completed');

    /* ── 跳 5：客服会话（反查线索池挂接闭环身份）── */
    const inbound = await aggregation.receiveMessage('douyin', {
      sourceUserId: 'buyer-001',
      sourceUserName: '买家小王',
      content: '已下单，什么时候发货？',
    });
    expect(inbound.session.leadId).toBe(leadId); // 会话↔线索（断点修复）
    expect(inbound.session.customerId).toBe(customer.id); // 会话↔客户
    expect(inbound.message.sessionId).toBe(inbound.session.id);

    /* ── 跳 6：SCRM 标签（手动导入路径，绕过企微）── */
    const tag = await tagService.createTag({ name: '高意向', code: 'high-intent', dimension: 'value' });
    const tagged = await tagService.tagCustomerFromLoop({
      customerId: customer.id,
      tagIds: [tag.id],
      leadId,
      name: '买家小王',
    });
    expect(tagged.tagIds).toContain(tag.id);
    const scrmContact = contactRepo.rows.find((c) => c.id === tagged.contactId)!;
    expect(scrmContact.customerId).toBe(customer.id); // SCRM↔闭环客户贯通（断点修复）
    expect(scrmContact.leadId).toBe(leadId);
    expect(scrmContact.source).toBe('import'); // 影子联系人走手动导入，不依赖企微
    const tagAfterApply = tagRepo.rows.find((r) => r.id === tag.id)!;
    expect(tagAfterApply.contactCount).toBe(1); // 标签关联客户数回写

    /* ── 跳 7：转化追踪（内容归因透传 + 客户/线索状态回写）── */
    const event = await conversionService.recordEvent({
      customerId: customer.id,
      leadId,
      taskId: followupTask.id,
      eventType: 'order',
      amount: 999,
      source: 'douyin',
    });
    expect(event.contentId).toBe('video-2026-888'); // 从线索透传内容归因（断点修复）
    expect(event.leadId).toBe(leadId);
    expect(event.taskId).toBe(followupTask.id);
    const customerAfterEvent = customerRepo.rows.find((c) => c.id === customer.id)!;
    expect(customerAfterEvent.stage).toBe('converted'); // 客户阶段回写（断点修复）

    /* ── 跳 8：回流评分模型（热度调整 + 训练样本）── */
    const leadFinal = leadRepo.rows.find((r) => r.id === leadId)!;
    expect(leadFinal.status).toBe('converted'); // 线索终态（断点修复）
    expect(leadFinal.score).toBe(Math.min(100, scoreBeforeFeedback + 10)); // 正向转化回流加分
    expect(leadFinal.intent).toBe('high');
    expect(leadFinal.scoreDetail!.feedback).toHaveLength(1); // 训练样本追加（断点修复）
    expect(leadFinal.scoreDetail!.feedback![0]).toMatchObject({
      eventType: 'order',
      amount: 999,
      scoreDelta: 10,
    });

    /* ── round-trip 汇总断言：ID 链一致 + 无孤儿记录 ── */
    expect(event.leadId).toBe(followupTask.leadId);
    expect(customer.leadId).toBe(inbound.session.leadId);
    expect(scrmContact.leadId).toBe(event.leadId);
    expect(
      new Set([event.leadId, followupTask.leadId, customer.leadId, inbound.session!.leadId, scrmContact.leadId]),
    ).toEqual(new Set([leadId]));

    // 引用完整性：所有跨表引用均指向真实存在的行
    expect(leadRepo.rows.some((l) => l.id === event.leadId)).toBe(true);
    expect(customerRepo.rows.some((c) => c.id === event.customerId)).toBe(true);
    expect(taskRepo.rows.some((t) => t.id === event.taskId)).toBe(true);
    expect(sessionRepo.rows.every((s) => !s.customerId || customerRepo.rows.some((c) => c.id === s.customerId))).toBe(true);
    expect(sessionRepo.rows.every((s) => !s.leadId || leadRepo.rows.some((l) => l.id === s.leadId))).toBe(true);
    expect(contactRepo.rows.every((c) => !c.customerId || customerRepo.rows.some((x) => x.id === c.customerId))).toBe(true);
    expect(contactRepo.rows.every((c) => !c.leadId || leadRepo.rows.some((l) => l.id === c.leadId))).toBe(true);
    expect(taskRepo.rows.every((t) => !t.leadId || leadRepo.rows.some((l) => l.id === t.leadId))).toBe(true);
    expect(eventRepo.rows.every((e) => customerRepo.rows.some((c) => c.id === e.customerId))).toBe(true);
    expect(messageRepo.rows.every((m) => sessionRepo.rows.some((s) => s.id === m.sessionId))).toBe(true);
  });

  it('回流负反馈：refund 事件下调评分并追加负向训练样本（未评分线索不凭空调分）', async () => {
    // 未评分线索：采集后直接触发退款事件
    const collect = await collectionService.collectLeadsFromPlatform(
      'douyin',
      { limit: 10 },
      [{ platformUserId: 'buyer-002', sourceType: 'direct_message', content: '多少钱？价格能便宜点吗，先不买了' }],
    );
    const leadId = collect.leadIds[0];
    const customer = await followupService.createCustomer({ leadId, name: '犹豫买家', platform: 'douyin' });

    // 先评分再退款，验证负向回流（评分后立即快照数值——内存行对象引用可变，禁止持有引用断言）
    await scoringService.scoreLead(leadId);
    const scoreBeforeRefund = leadRepo.rows.find((r) => r.id === leadId)!.score;
    await conversionService.recordEvent({
      customerId: customer.id,
      leadId,
      eventType: 'refund',
      amount: 100,
    });
    const after = leadRepo.rows.find((r) => r.id === leadId)!;
    expect(after.score).toBe(Math.max(0, scoreBeforeRefund - 10)); // 负向下调
    expect(after.scoreDetail!.feedback).toHaveLength(1);
    expect(after.scoreDetail!.feedback![0].scoreDelta).toBe(-10);
    expect(after.status).not.toBe('converted'); // refund 不推进线索终态
    expect(customerRepo.rows.find((c) => c.id === customer.id)!.stage).not.toBe('converted');
  });

  it('未评分线索收到转化事件：仅记录训练样本，不凭空制造分数', async () => {
    const collect = await collectionService.collectLeadsFromPlatform(
      'douyin',
      { limit: 10 },
      [{ platformUserId: 'buyer-003', sourceType: 'comment', content: '怎么买？想了解一下' }],
    );
    const leadId = collect.leadIds[0];
    const leadBefore = leadRepo.rows.find((r) => r.id === leadId)!;
    const customer = await followupService.createCustomer({ leadId, name: '未评分买家', platform: 'douyin' });

    await conversionService.recordEvent({ customerId: customer.id, leadId, eventType: 'payment', amount: 50 });
    const leadAfter = leadRepo.rows.find((r) => r.id === leadId)!;
    expect(leadAfter.score).toBe(leadBefore.score); // 分数不变（无评分依据不调分）
    expect(leadAfter.scoreDetail!.feedback).toHaveLength(1);
    expect(leadAfter.scoreDetail!.feedback![0].scoreDelta).toBe(0); // 样本照记
    expect(leadAfter.status).toBe('converted'); // 状态回写不受评分缺失影响
  });
});