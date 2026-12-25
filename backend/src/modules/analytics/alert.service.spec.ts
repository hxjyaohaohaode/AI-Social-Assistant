/**
 * AlertService drop/spike 语义修复单测（2026-08-23 P2）。
 *
 * 修复背景：此前 checkThreshold 将 threshold（本应为百分比阈值）误作基线
 * 传入 calcDropPercent，即 `calcDropPercent(current, threshold) > threshold`，
 * 导致 drop 规则永远无法触发、spike 语义错误。现改为：基线取最近
 * BASELINE_WINDOW_POINTS 个数据点的历史均值，threshold 为百分比。
 */
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AnalyticsAlertRuleEntity } from './analytics-alert-rule.entity';
import { AnalyticsAlertEventEntity } from './analytics-alert-event.entity';
import { ContentStatEntity } from '../content/entities/content-stat.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { NotificationService } from '../notification/notification.service';
import { AlertService } from './alert.service';

function makeQb(overrides: {
  rawOne?: unknown;
  rawMany?: unknown;
}) {
  return {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getRawOne: jest.fn().mockResolvedValue(overrides.rawOne ?? null),
    getRawMany: jest.fn().mockResolvedValue(overrides.rawMany ?? []),
  };
}

describe('AlertService drop/spike 百分比语义（P2）', () => {
  let service: AlertService;
  let ruleRepo: { find: jest.Mock; create: jest.Mock; save: jest.Mock };
  let eventRepo: { create: jest.Mock; save: jest.Mock };
  let statRepoQb: ReturnType<typeof makeQb>;
  let notification: { sendSystemAlert: jest.Mock };

  function makeRule(overrides: Partial<AnalyticsAlertRuleEntity>): AnalyticsAlertRuleEntity {
    return {
      id: 'rule-1',
      name: '播放量骤降',
      metric: 'views',
      operator: 'drop',
      threshold: 20,
      severity: 'warning',
      platform: '',
      cooldownMinutes: 60,
      isEnabled: true,
      lastTriggeredAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    } as AnalyticsAlertRuleEntity;
  }

  beforeEach(async () => {
    ruleRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((d) => d),
      save: jest.fn(async (r) => r),
    };
    eventRepo = {
      create: jest.fn((d) => d),
      save: jest.fn(async (e) => ({ ...e, id: 'evt-1' })),
    };
    statRepoQb = makeQb({});
    const statRepo = { createQueryBuilder: jest.fn(() => statRepoQb) };
    const accountRepo = { createQueryBuilder: jest.fn(() => makeQb({})) };
    notification = { sendSystemAlert: jest.fn(async () => undefined) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AlertService,
        { provide: getRepositoryToken(AnalyticsAlertRuleEntity), useValue: ruleRepo },
        { provide: getRepositoryToken(AnalyticsAlertEventEntity), useValue: eventRepo },
        { provide: getRepositoryToken(ContentStatEntity), useValue: statRepo },
        { provide: getRepositoryToken(PlatformAccountEntity), useValue: accountRepo },
        { provide: NotificationService, useValue: notification },
      ],
    }).compile();

    service = moduleRef.get(AlertService);
  });

  it('drop：当前值较窗口均值跌幅超过百分比阈值 → 触发事件', async () => {
    // 当前聚合值 50；基线窗口（最近10点）均值 (190+200+210)/3=200 → 跌幅 75% > 20%
    statRepoQb.getRawOne.mockResolvedValue({ value: '50' });
    statRepoQb.getRawMany.mockResolvedValue([
      { value: '190' },
      { value: '200' },
      { value: '210' },
    ]);

    const event = await service.evaluateRule(makeRule({ operator: 'drop', threshold: 20 }));

    expect(event).not.toBeNull();
    expect(eventRepo.save).toHaveBeenCalled();
    expect(notification.sendSystemAlert).toHaveBeenCalled();
    expect(String((event as { message?: string }).message)).toContain('下降幅度超过');
  });

  it('drop：跌幅未超百分比阈值 → 不触发', async () => {
    // 当前值 190 vs 基线 200 → 跌幅 5% < 20%
    statRepoQb.getRawOne.mockResolvedValue({ value: '190' });
    statRepoQb.getRawMany.mockResolvedValue([{ value: '200' }]);

    const event = await service.evaluateRule(makeRule({ operator: 'drop', threshold: 20 }));

    expect(event).toBeNull();
    expect(eventRepo.save).not.toHaveBeenCalled();
  });

  it('spike：当前值较窗口均值涨幅超过百分比阈值 → 触发', async () => {
    // 当前值 300 vs 基线均值 100 → 涨幅 200% > 50%
    statRepoQb.getRawOne.mockResolvedValue({ value: '300' });
    statRepoQb.getRawMany.mockResolvedValue([{ value: '90' }, { value: '110' }]);

    const event = await service.evaluateRule(makeRule({ operator: 'spike', threshold: 50 }));

    expect(event).not.toBeNull();
    expect(String((event as { message?: string }).message)).toContain('上涨幅度超过');
  });

  it('drop 基线无历史数据（null）→ 跳过不误报', async () => {
    statRepoQb.getRawOne.mockResolvedValue({ value: '0' });
    statRepoQb.getRawMany.mockResolvedValue([]);

    const event = await service.evaluateRule(makeRule({ operator: 'drop', threshold: 10 }));

    expect(event).toBeNull();
  });

  it('冷却期内规则不重复触发', async () => {
    statRepoQb.getRawOne.mockResolvedValue({ value: '50' });
    statRepoQb.getRawMany.mockResolvedValue([{ value: '200' }]);

    const event = await service.evaluateRule(
      makeRule({ lastTriggeredAt: new Date(Date.now() - 60 * 1000) }),
    );

    expect(event).toBeNull();
  });

  it('绝对阈值（gt）语义保持不变', async () => {
    statRepoQb.getRawOne.mockResolvedValue({ value: '5000' });

    const triggeredEvent = await service.evaluateRule(makeRule({ operator: 'gt', threshold: 100 }));
    expect(triggeredEvent).not.toBeNull();

    statRepoQb.getRawOne.mockResolvedValue({ value: '5' });
    const quietEvent = await service.evaluateRule(makeRule({ operator: 'gt', threshold: 100 }));
    expect(quietEvent).toBeNull();
  });
});
