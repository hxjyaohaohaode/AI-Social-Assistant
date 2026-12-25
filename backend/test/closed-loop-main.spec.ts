/**
 * Task 4.1 主闭环端到端集成测试（deep-harden-fallback-matrix / Wave 5）
 *
 * 闭环跳序：
 *   选题(topic-planner) → 创作(content) → 送审(review) → 三级审核通过
 *   → 入发布队列(PUBLISH_QUEUE, mock 消费) → mock 发布执行器(publisher)
 *   → 数据追踪记录(analytics) → 模拟数据回收(updateTrackingMetrics)
 *   → 反馈汇聚回哺选题(feedback-loop.syncFeedbackToTopics)
 *
 * 断言维度：
 *   1. 每跳记录存在且 ID 链可追溯：topicId → contentId → reviewId → publishRecordId → trackingId → content_stats → topic 回写
 *   2. 状态流转事件：topic draft→in_progress→completed；content draft→pending_review→published
 *   3. 无孤儿记录：各表外键引用字段指向的父行必须存在
 *   4. owner 口径：syncFeedbackToTopics(userId) 仅回写该用户名下选题
 *
 * mock 策略：队列（publishQueue.add 捕获后手动驱动 executePublish 模拟消费者）、
 * 外部平台（publisherFactory 返回 mock 发布器）、仓储（内存实现 TypeORM Repository 子集）。
 * 服务层全部为真实实例，跨服务数据经共享内存仓储真实流转。
 */
import { TopicPlannerService } from '../src/modules/topic-planner/topic-planner.service';
import { ContentService } from '../src/modules/content/content.service';
import { ReviewService } from '../src/modules/review/review.service';
import { PublishService } from '../src/modules/publish/publish.service';
import { AnalyticsService } from '../src/modules/analytics/analytics.service';
import { FeedbackLoopService } from '../src/modules/feedback-loop/feedback-loop.service';
import { LLMRouterService } from '../src/modules/ai/services/llm-router.service';
import { NotificationService } from '../src/modules/notification/notification.service';

type Row = Record<string, unknown> & { id?: string };

/** 内存仓储：实现本闭环链路用到的 TypeORM Repository 方法子集（where 全字段相等匹配） */
class MemoryRepo<T extends Row> {
  rows: T[] = [];
  private seq = 0;

  private matches(row: T, where: Record<string, unknown> | undefined): boolean {
    if (!where) return true;
    return Object.entries(where).every(([k, v]) => row[k] === v);
  }

  create = jest.fn((partial: Partial<T>): T => ({ ...(partial as object) } as T));

  save = jest.fn(async (entity: T): Promise<T> => {
    const e = { ...entity };
    if (!e.id) {
      this.seq += 1;
      e.id = 'gen-' + this.seq;
    }
    const idx = this.rows.findIndex((r) => r.id === e.id);
    if (idx >= 0) this.rows[idx] = { ...this.rows[idx], ...e };
    else this.rows.push(e);
    return { ...e };
  });

  findOne = jest.fn(async (opts?: { where?: Record<string, unknown> }): Promise<T | null> => {
    const found = this.rows.find((r) => this.matches(r, opts?.where));
    return found ? { ...found } : null;
  });

  find = jest.fn(async (opts?: { where?: Record<string, unknown> }): Promise<T[]> =>
    this.rows.filter((r) => this.matches(r, opts?.where)).map((r) => ({ ...r })),
  );

  update = jest.fn(async (
    criteria: string | Record<string, unknown>,
    partial: Record<string, unknown>,
  ): Promise<{ affected: number }> => {
    const where = typeof criteria === 'string' ? { id: criteria } : criteria;
    let affected = 0;
    this.rows.forEach((r, i) => {
      if (this.matches(r, where)) {
        this.rows[i] = { ...r, ...partial };
        affected += 1;
      }
    });
    return { affected };
  });
}

describe('主闭环 round-trip：选题 → 创作 → 审核 → 发布 → 数据回收 → 反馈回哺（Task 4.1）', () => {
  const USER = 'user-1';
  let topicRepo: MemoryRepo<Record<string, unknown>>;
  let contentRepo: MemoryRepo<Record<string, unknown>>;
  let versionRepo: MemoryRepo<Record<string, unknown>>;
  let statRepo: MemoryRepo<Record<string, unknown>>;
  let reviewRepo: MemoryRepo<Record<string, unknown>>;
  let recordRepo: MemoryRepo<Record<string, unknown>>;
  let trackingRepo: MemoryRepo<Record<string, unknown>>;
  let accountRepo: MemoryRepo<Record<string, unknown>>;
  let collectedRepo: MemoryRepo<Record<string, unknown>>;
  let publishQueueAdd: jest.Mock;
  let topicPlanner: TopicPlannerService;
  let contentService: ContentService;
  let reviewService: ReviewService;
  let publishService: PublishService;
  let analyticsService: AnalyticsService;
  let feedbackLoop: FeedbackLoopService;

  beforeEach(() => {
    topicRepo = new MemoryRepo();
    contentRepo = new MemoryRepo();
    versionRepo = new MemoryRepo();
    statRepo = new MemoryRepo();
    reviewRepo = new MemoryRepo();
    recordRepo = new MemoryRepo();
    trackingRepo = new MemoryRepo();
    accountRepo = new MemoryRepo();
    collectedRepo = new MemoryRepo();
    publishQueueAdd = jest.fn().mockResolvedValue({ id: 'job-1' });

    const llmRouter = {
      // AI 初审不可用：submit 的异步 runAiReview 快速失败落 pending，人工审核照常推进
      chat: jest.fn().mockRejectedValue(new Error('llm unavailable in closed-loop test')),
    };
    const notificationService = { create: jest.fn().mockResolvedValue(undefined) };

    topicPlanner = new TopicPlannerService(
      topicRepo as never,
      collectedRepo as never,
      llmRouter as unknown as LLMRouterService,
    );
    contentService = new ContentService(
      contentRepo as never,
      versionRepo as never,
      statRepo as never,
      { softDelete: jest.fn() } as never,
      topicRepo as never,
    );
    reviewService = new ReviewService(
      reviewRepo as never,
      llmRouter as unknown as LLMRouterService,
      notificationService as unknown as NotificationService,
      contentRepo as never,
    );
    analyticsService = new AnalyticsService(
      contentRepo as never,
      statRepo as never,
      recordRepo as never,
      accountRepo as never,
      trackingRepo as never,
    );
    publishService = new PublishService(
      recordRepo as never,
      { check: jest.fn().mockResolvedValue({ passed: true, violations: [] }) } as never,
      {
        getPublisher: jest.fn().mockReturnValue({
          // mock 发布执行器：模拟外部平台发布成功
          publish: jest.fn().mockResolvedValue({
            status: 'published',
            postId: 'post-mock-1',
            postUrl: 'https://platform.example/post-mock-1',
          }),
        }),
      } as never,
      {
        findAccountById: jest.fn().mockResolvedValue({
          id: 'account-1',
          platform: 'douyin',
          displayName: '矩阵账号A',
          accessToken: 'enc-token',
        }),
        decryptToken: jest.fn().mockReturnValue('raw-token'),
      } as never,
      contentService,
      { add: publishQueueAdd } as never,
      { assertQueueAvailable: jest.fn().mockResolvedValue(undefined) } as never,
      {
        acquireLock: jest.fn().mockResolvedValue('lock-1'),
        releaseLock: jest.fn().mockResolvedValue(true),
      } as never,
      analyticsService,
    );
    feedbackLoop = new FeedbackLoopService(
      contentRepo as never,
      statRepo as never,
      recordRepo as never,
      accountRepo as never,
      {} as never,
      {} as never,
      {} as never,
      llmRouter as unknown as LLMRouterService,
      notificationService as unknown as NotificationService,
      topicRepo as never,
    );
  });

  it('全链路：每跳记录存在、ID 链可追溯、状态机流转、无孤儿记录', async () => {
    // ===== 跳 1：选题创建 =====
    const topic = await topicPlanner.create(USER, {
      title: '闭环测试选题',
      description: '验证主数据闭环打通',
      platform: 'douyin',
    });
    expect(topicRepo.rows).toHaveLength(1);
    expect(topic.status).toBe('draft');

    // ===== 跳 2：采纳选题生成内容（显式血缘 topicId + 选题状态事件） =====
    const content = await contentService.create(
      {
        title: '闭环测试内容',
        body: '正文',
        contentType: 'video',
        platform: 'douyin',
        topicId: topic.id as string,
      },
      USER,
    );
    expect(content.topicId).toBe(topic.id);
    expect(
      topicRepo.rows.find((t) => t.id === topic.id)?.status,
    ).toBe('in_progress'); // 选题状态事件：draft → in_progress
    expect(content.status).toBe('draft');

    // ===== 跳 3：送审（contentId 显式引用 + 内容状态投影 pending_review） =====
    const review = await reviewService.submit(USER, {
      contentId: content.id as string,
      platform: 'douyin',
    });
    // 等待 submit fire-and-forget 的 AI 初审链路落定（llm mock reject → status=pending）
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(review.contentId).toBe(content.id);
    expect(
      contentRepo.rows.find((c) => c.id === content.id)?.status,
    ).toBe('pending_review'); // 内容状态投影：draft → pending_review

    // ===== 跳 4：三级审核全部通过（first → second → final → approved） =====
    await reviewService.approve(review.id as string, 'reviewer-1', {});
    await reviewService.approve(review.id as string, 'reviewer-2', {});
    const approvedReview = await reviewService.approve(
      review.id as string,
      'reviewer-3',
      {},
    );
    expect(approvedReview.status).toBe('approved');
    expect(approvedReview.stage).toBe('final');
    expect(approvedReview.stageHistory).toHaveLength(3);

    // ===== 跳 5：入发布队列（publish_records 落库 + PUBLISH_QUEUE job payload 贯穿） =====
    const publishRecord = await publishService.schedulePublish(
      content.id as string,
      'douyin',
      'account-1',
      USER,
    );
    expect(publishRecord.contentId).toBe(content.id);
    expect(publishRecord.status).toBe('queued');
    expect(publishQueueAdd).toHaveBeenCalledWith(
      'publish',
      expect.objectContaining({
        recordId: publishRecord.id,
        contentId: content.id,
        platform: 'douyin',
        accountId: 'account-1',
        userId: USER,
      }),
      expect.anything(),
    );

    // ===== 跳 6：mock 队列消费者驱动发布执行器（外部平台 mock） =====
    await publishService.executePublish(
      publishRecord.id as string,
      content.id as string,
      'douyin',
      'account-1',
    );
    const publishedRecord = recordRepo.rows.find(
      (r) => r.id === publishRecord.id,
    );
    expect(publishedRecord?.status).toBe('published');
    expect(publishedRecord?.platformPostId).toBe('post-mock-1');
    expect(publishedRecord?.publishedAt).toBeInstanceOf(Date);
    // 发布跳状态事件：内容状态 pending_review → published（写路径收敛于 ContentService.markPublished）
    expect(
      contentRepo.rows.find((c) => c.id === content.id)?.status,
    ).toBe('published');
    // 发布 → 数据追踪记录（publishRecordId/contentId 双贯穿，Task 7.1 既有链路）
    expect(trackingRepo.rows).toHaveLength(1);
    expect(trackingRepo.rows[0].publishRecordId).toBe(publishRecord.id);
    expect(trackingRepo.rows[0].contentId).toBe(content.id);
    expect(trackingRepo.rows[0].metrics).toMatchObject({
      plays: 0,
      likes: 0,
    });

    // ===== 跳 7：模拟数据回收（平台指标回传 + 按内容聚合回写 content_stats） =====
    await analyticsService.updateTrackingMetrics(
      publishRecord.id as string,
      { plays: 1200, likes: 300, comments: 80, shares: 40, saves: 60 },
      'platform',
    );
    expect(trackingRepo.rows[0].metrics).toMatchObject({ plays: 1200, likes: 300 });
    expect(trackingRepo.rows[0].source).toBe('platform');
    const contentStat = statRepo.rows.find((s) => s.contentId === content.id);
    expect(contentStat).toBeDefined();
    expect(contentStat?.views).toBe(1200);
    expect(contentStat?.likes).toBe(300);
    expect(contentStat?.lastCollectedAt).toBeInstanceOf(Date);

    // ===== 跳 8：反馈汇聚回哺选题（feedback-loop → topic，闭环最后一跳） =====
    const feedbackResults = await feedbackLoop.syncFeedbackToTopics(USER);
    expect(feedbackResults).toHaveLength(1);
    expect(feedbackResults[0].topicId).toBe(topic.id);
    expect(feedbackResults[0].contentCount).toBe(1);
    expect(feedbackResults[0].hotScore).toBeGreaterThan(0);
    const fedTopic = topicRepo.rows.find((t) => t.id === topic.id);
    expect(fedTopic?.status).toBe('completed'); // 选题状态事件：in_progress → completed
    expect((fedTopic?.hotScore as number)).toBeGreaterThan(0);
    expect(fedTopic?.lastFeedbackAt).toBeInstanceOf(Date);
    expect(fedTopic?.feedbackMeta).toMatchObject({
      contentCount: 1,
      views: 1200,
      likes: 300,
    });

    // ===== round-trip：ID 链可追溯（topicId → contentId → reviewId → publishRecordId → tracking → stats → topic 回写） =====
    const contentRow = contentRepo.rows.find((c) => c.topicId === topic.id);
    expect(contentRow).toBeDefined();
    const reviewRow = reviewRepo.rows.find((r) => r.contentId === contentRow?.id);
    expect(reviewRow).toBeDefined();
    const recordRow = recordRepo.rows.find((r) => r.contentId === contentRow?.id);
    expect(recordRow).toBeDefined();
    const trackingRow = trackingRepo.rows.find(
      (t) => t.publishRecordId === recordRow?.id,
    );
    expect(trackingRow?.contentId).toBe(contentRow?.id);
    const statRow = statRepo.rows.find((s) => s.contentId === contentRow?.id);
    expect(statRow?.views).toBe(1200);
    expect(topicRepo.rows.find((t) => t.id === topic.id)?.status).toBe('completed');

    // ===== 无孤儿记录：各表外键引用字段指向的父行必须存在 =====
    const topicIds = new Set(topicRepo.rows.map((t) => t.id));
    const contentIds = new Set(contentRepo.rows.map((c) => c.id));
    const recordIds = new Set(recordRepo.rows.map((r) => r.id));
    for (const c of contentRepo.rows) {
      if (c.topicId !== undefined && c.topicId !== null) {
        expect(topicIds.has(c.topicId as string)).toBe(true);
      }
    }
    for (const r of reviewRepo.rows) {
      expect(contentIds.has(r.contentId as string)).toBe(true);
    }
    for (const r of recordRepo.rows) {
      expect(contentIds.has(r.contentId as string)).toBe(true);
    }
    for (const t of trackingRepo.rows) {
      expect(recordIds.has(t.publishRecordId as string)).toBe(true);
      expect(contentIds.has(t.contentId as string)).toBe(true);
    }
    for (const s of statRepo.rows) {
      expect(contentIds.has(s.contentId as string)).toBe(true);
    }
  });

  it('owner 口径：syncFeedbackToTopics 对非本人选题零误写（Task 1.3 actor 尾参约束）', async () => {
    const topic = await topicPlanner.create(USER, {
      title: '他人不可回写',
      description: 'owner 口径防护',
      platform: 'douyin',
    });
    const content = await contentService.create(
      {
        title: 'owner 口径内容',
        contentType: 'video',
        topicId: topic.id as string,
      },
      USER,
    );
    // 直接铺底数据：内容已发布且回收到指标（stat.lastCollectedAt 非空才触发 completed）
    await contentRepo.update(content.id as string, { status: 'published' });
    await statRepo.update({ contentId: content.id }, {
      contentId: content.id,
      views: 500,
      likes: 100,
      comments: 20,
      shares: 10,
      saves: 5,
      engagementRate: 0.27,
      lastCollectedAt: new Date(),
    });

    // 以他人身份汇聚：where { id, userId } 不匹配 → 不回写
    const results = await feedbackLoop.syncFeedbackToTopics('attacker-user');
    expect(results).toHaveLength(1); // 聚合结果仍返回（内容血缘存在）
    const topicRow = topicRepo.rows.find((t) => t.id === topic.id);
    expect(topicRow?.status).toBe('in_progress'); // 未被推进为 completed
    expect(topicRow?.hotScore).toBeUndefined(); // 未写入热度（实体默认值仅 DB 层生效）
    expect(topicRow?.lastFeedbackAt).toBeUndefined();

    // 本人身份汇聚：正常回写
    await feedbackLoop.syncFeedbackToTopics(USER);
    const ownRow = topicRepo.rows.find((t) => t.id === topic.id);
    expect(ownRow?.status).toBe('completed');
    expect((ownRow?.hotScore as number)).toBeGreaterThan(0);
  });
});
