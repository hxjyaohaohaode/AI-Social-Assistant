import { CapabilitiesService } from './capabilities.service';
import {
  CAPABILITY_REGISTRY,
  CapabilityFlag,
} from './capabilities.constants';

/**
 * CapabilitiesService 单元测试 — Task 2.1 能力注册表。
 *
 * 覆盖场景：
 *   1. 聚合结构完整性：platforms / ai_providers / python_bridge 三段齐备，
 *      且核心平台（抖音/小红书/视频号/企微）与 AI 供应商键存在
 *   2. 每个 available=false 的能力必携带 reason 与 evidence（不允许无依据的 false）
 *   3. reason 取值限定在 {'NotImplemented','PendingIntegration'} 语义集内
 *   4. 深拷贝防篡改：修改返回值不影响注册表常量与后续调用
 *   5. H-09 显式未实现清单全部入表（视频号 OAuth/token refresh、企微同步、
 *      bilibili/weibo/zhihu/tieba 模型、jimeng/kling/volcengine 余额、
 *      Python 扫码登录/采集、小红书搜索、视频号图文/数据回流）
 *
 * 信息时效：截至 2026-08-14
 */

/** 递归收集能力表中的全部 CapabilityFlag */
function collectFlags(
  value: unknown,
  acc: { key: string; flag: CapabilityFlag }[] = [],
): { key: string; flag: CapabilityFlag }[] {
  if (Array.isArray(value)) {
    value.forEach((v) => collectFlags(v, acc));
    return acc;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (
      typeof obj.available === 'boolean' &&
      typeof obj.evidence === 'string'
    ) {
      acc.push({ key: '', flag: obj as unknown as CapabilityFlag });
      return acc;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object') {
        const before = acc.length;
        collectFlags(v, acc);
        for (let i = before; i < acc.length; i++) {
          if (!acc[i].key) acc[i].key = k;
        }
      }
    }
  }
  return acc;
}

describe('CapabilitiesService', () => {
  let service: CapabilitiesService;

  beforeEach(() => {
    service = new CapabilitiesService();
  });

  describe('聚合结构完整性', () => {
    it('应包含 platforms / ai_providers / python_bridge 三段与版本号', () => {
      const result = service.getCapabilities();

      expect(typeof result.version).toBe('string');
      expect(result.version.length).toBeGreaterThan(0);
      expect(typeof result.generatedAt).toBe('string');
      expect(Object.keys(result.platforms)).toEqual(
        expect.arrayContaining([
          'douyin',
          'xiaohongshu',
          'wechat_channel',
          'wecom',
          'bilibili',
          'weibo',
          'zhihu',
          'tieba',
          'kuaishou',
        ]),
      );
      expect(Object.keys(result.ai_providers)).toEqual(
        expect.arrayContaining(['deepseek', 'minimax', 'jimeng', 'kling', 'volcengine']),
      );
      expect(Object.keys(result.python_bridge)).toEqual(
        expect.arrayContaining(['qr_login', 'crawl']),
      );
    });

    it('抖音与小红书核心能力应为可用（真实 OAuth 已实现）', () => {
      const result = service.getCapabilities();

      expect((result.platforms.douyin.oauth as CapabilityFlag).available).toBe(true);
      expect((result.platforms.douyin.publish as CapabilityFlag).available).toBe(true);
      expect((result.platforms.xiaohongshu.oauth as CapabilityFlag).available).toBe(true);
      expect((result.platforms.xiaohongshu.publish as CapabilityFlag).available).toBe(true);
    });
  });

  describe('false 能力完整声明约束', () => {
    it('每个 available=false 的能力必须携带 reason 与 evidence', () => {
      const result = service.getCapabilities();
      const flags = [
        ...collectFlags(result.platforms),
        ...collectFlags(result.ai_providers),
        ...collectFlags(result.python_bridge),
      ];

      expect(flags.length).toBeGreaterThan(0);

      const unavailable = flags.filter((f) => !f.flag.available);
      expect(unavailable.length).toBeGreaterThan(0);

      for (const { key, flag } of unavailable) {
        expect({ key, reason: flag.reason }).toEqual({
          key,
          reason: expect.stringMatching(/^(NotImplemented|PendingIntegration)$/),
        });
        expect({ key, evidence: flag.evidence }).toEqual({
          key,
          evidence: expect.any(String),
        });
        expect({ key, description: flag.description }).toEqual({
          key,
          description: expect.stringMatching(/\S+/),
        });
      }
    });

    it('available=true 的能力必须携带 evidence（可审计）', () => {
      const result = service.getCapabilities();
      const flags = [
        ...collectFlags(result.platforms),
        ...collectFlags(result.ai_providers),
        ...collectFlags(result.python_bridge),
      ];

      for (const { flag } of flags.filter((f) => f.flag.available)) {
        expect(flag.evidence).toEqual(expect.stringMatching(/\S+/));
      }
    });
  });

  describe('H-09 显式未实现清单全部入表', () => {
    it('视频号：oauth / token_refresh / publish_via_api / note_publish / data_collection 均为 false', () => {
      const wc = service.getCapabilities().platforms.wechat_channel;

      expect((wc.oauth as CapabilityFlag).available).toBe(false);
      expect((wc.oauth as CapabilityFlag).reason).toBe('NotImplemented');
      expect(wc.token_refresh?.available).toBe(false);
      expect(wc.publish_via_api?.available).toBe(false);
      expect(wc.note_publish?.available).toBe(false);
      expect(wc.data_collection?.available).toBe(false);
      // Cookie/RPA 通道保留可用
      expect((wc.publish as CapabilityFlag).available).toBe(true);
    });

    it('企微：contact_sync 为 false（对应 POST /scrm/contacts/sync 501）', () => {
      const contactSync = service.getCapabilities().platforms.wecom.contact_sync as CapabilityFlag;

      expect(contactSync.available).toBe(false);
      expect(contactSync.reason).toBe('NotImplemented');
      expect(contactSync.evidence).toContain('scrm.service.ts');
    });

    it('bilibili/weibo/zhihu/tieba：model 均为 false，快手为 true', () => {
      const { platforms } = service.getCapabilities();

      for (const p of ['bilibili', 'weibo', 'zhihu', 'tieba'] as const) {
        const model = platforms[p].model as CapabilityFlag;
        expect(model.available).toBe(false);
        expect(model.reason).toBe('NotImplemented');
        expect(model.evidence).toContain('model/__init__.py');
      }
      expect((platforms.kuaishou.model as CapabilityFlag).available).toBe(true);
    });

    it('小红书：search 为 false，其余核心能力可用', () => {
      const xhs = service.getCapabilities().platforms.xiaohongshu;

      expect(xhs.search?.available).toBe(false);
      expect(xhs.search?.reason).toBe('NotImplemented');
      expect(xhs.data_collection?.available).toBe(true);
    });

    it('AI 供应商余额：deepseek/minimax 可用，jimeng/kling/volcengine 未实现', () => {
      const { ai_providers } = service.getCapabilities();

      expect(ai_providers.deepseek.balance?.available).toBe(true);
      expect(ai_providers.minimax.balance?.available).toBe(true);
      for (const p of ['jimeng', 'kling', 'volcengine'] as const) {
        expect(ai_providers[p].balance?.available).toBe(false);
        expect(ai_providers[p].balance?.reason).toBe('NotImplemented');
      }
    });

    it('Python 桥接：qr_login 未实现，crawl 待接入', () => {
      const bridge = service.getCapabilities().python_bridge;

      expect(bridge.qr_login?.available).toBe(false);
      expect(bridge.qr_login?.reason).toBe('NotImplemented');
      expect(bridge.crawl?.available).toBe(false);
      expect(bridge.crawl?.reason).toBe('PendingIntegration');
    });
  });

  describe('深拷贝防篡改', () => {
    it('修改返回值不影响注册表常量与后续调用', () => {
      const first = service.getCapabilities();
      if (first.platforms.wechat_channel.oauth) {
        first.platforms.wechat_channel.oauth.available = true;
      }
      first.ai_providers.volcengine.balance = { available: true, evidence: 'tampered' };

      const second = service.getCapabilities();
      expect(second.platforms.wechat_channel.oauth?.available).toBe(false);
      expect(second.ai_providers.volcengine.balance?.available).toBe(false);
      expect(CAPABILITY_REGISTRY.platforms.wechat_channel.oauth?.available).toBe(false);
    });
  });
});
