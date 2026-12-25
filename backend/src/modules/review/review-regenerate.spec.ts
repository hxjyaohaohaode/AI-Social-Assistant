import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ReviewService } from './review.service';
import { ReviewTaskEntity } from './review-task.entity';
import { LLMRouterService } from '../ai/services/llm-router.service';
import { NotificationService } from '../notification/notification.service';

/**
 * Task 2.2 / H-04：打回重生成测试
 *
 * 断言核心：
 * 1. 打回链路完整（status=rejected + stageHistory + rejectReason + 通知创作者）
 * 2. LLM 指导失败降级为通用指导（不伪造 AI 结果，不阻塞打回）
 * 3. approved 终审任务拒绝打回（400）
 */
function taskRow(overrides: Partial<ReviewTaskEntity> = {}): ReviewTaskEntity {
  const row = {
    id: 'r1',
    userId: 'creator-1',
    contentId: 'c1',
    contentTitle: '测试标题',
    platform: 'douyin',
    status: 'ai_rejected',
    stage: 'first',
    stageHistory: [],
    suggestions: null,
    reviewerId: null,
    reviewerComment: null,
    rejectReason: null,
    reviewedAt: null,
  } as unknown as ReviewTaskEntity;
  return { ...row, ...overrides };
}

describe('ReviewService.regenerate（Task 2.2）', () => {
  let service: ReviewService;
  let reviewRepo: { findOne: jest.Mock; save: jest.Mock };
  let llmRouter: { chat: jest.Mock };
  let notificationService: { create: jest.Mock };

  beforeEach(() => {
    reviewRepo = { findOne: jest.fn(), save: jest.fn((x) => x) };
    llmRouter = { chat: jest.fn() };
    notificationService = { create: jest.fn().mockResolvedValue(undefined) };
    service = new ReviewService(
      reviewRepo as never,
      llmRouter as unknown as LLMRouterService,
      notificationService as unknown as NotificationService,
      // Task 4.1 主闭环：审核状态回写内容投影新增 contentRepo 依赖
      { update: jest.fn() } as never,
    );
  });

  it('打回链路完整：rejected + 历史 + 原因 + AI 指导 + 通知创作者', async () => {
    reviewRepo.findOne.mockResolvedValue(taskRow());
    llmRouter.chat.mockResolvedValue({ content: '1. 强化开头钩子\n2. 补充数据佐证\n3. 缩短到 60 秒' });

    const saved = await service.regenerate('r1', 'reviewer-1', { comment: '开头太拖沓' });

    expect(saved.status).toBe('rejected');
    expect(saved.rejectReason).toContain('开头太拖沓');
    expect(saved.stageHistory?.[0]).toMatchObject({ action: 'rejected', reviewerId: 'reviewer-1' });
    expect(saved.suggestions).toEqual(['强化开头钩子', '补充数据佐证', '缩短到 60 秒']);
    expect(notificationService.create).toHaveBeenCalledWith(
      'creator-1',
      'review_result',
      '打回重生成',
      expect.stringContaining('测试标题'),
      expect.objectContaining({ action: 'regenerate' }),
    );
  });

  it('LLM 失败：降级为通用指导，打回不阻塞（不伪造 AI 结果）', async () => {
    reviewRepo.findOne.mockResolvedValue(taskRow());
    llmRouter.chat.mockRejectedValue(new Error('llm down'));

    const saved = await service.regenerate('r1', 'reviewer-1', {});

    expect(saved.status).toBe('rejected');
    expect(saved.suggestions).toHaveLength(2);
    expect(saved.suggestions?.[0]).toContain('重新组织内容结构');
  });

  it('approved 终审任务：拒绝打回（400），零写操作', async () => {
    reviewRepo.findOne.mockResolvedValue(taskRow({ status: 'approved' }));
    await expect(service.regenerate('r1', 'reviewer-1', {})).rejects.toThrow(BadRequestException);
    expect(reviewRepo.save).not.toHaveBeenCalled();
  });

  it('任务不存在：404 透传', async () => {
    reviewRepo.findOne.mockResolvedValue(null);
    await expect(service.regenerate('rX', 'reviewer-1', {})).rejects.toThrow(NotFoundException);
  });
});
