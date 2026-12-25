import { ContentFeedbackService } from './content-feedback.service';

/**
 * ContentFeedbackService 分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：extractDNA 的标题问句三分支/数字/emoji 正则、字段缺省兜底链、
 * tags→hashtags 回退、updateDNAWeights 的 try/catch、getTopDNA 占位空数组。
 */
describe('ContentFeedbackService（内容 DNA 提取）', () => {
  let service: ContentFeedbackService;

  beforeEach(() => {
    service = new ContentFeedbackService();
  });

  describe('extractDNA', () => {
    it('全量字段命中：问号标题 + 数字 + emoji + tags', () => {
      const dna = service.extractDNA({
        title: '3 个技巧让你起飞🚀？',
        body: '正文',
        tags: ['#a', '#b'],
        contentType: 'article',
        platform: 'xhs',
        style: 'pro',
      });
      expect(dna).toMatchObject({
        titleLength: 12, // 🚀 为代理对占 2 个 code unit
        hasQuestionTitle: true,
        hasNumberTitle: true,
        hasEmoji: true,
        bodyLength: 2,
        hashTagCount: 2,
        contentType: 'article',
        platform: 'xhs',
        style: 'pro',
      });
    });

    it('中文问号「？」与「吗」分别触发问句判定', () => {
      expect(service.extractDNA({ title: '这样做对吗' }).hasQuestionTitle).toBe(true);
      expect(service.extractDNA({ title: '如何起飞？' }).hasQuestionTitle).toBe(true);
    });

    it('无问号/无数字/无 emoji 的标题 → 三特征全 false', () => {
      const dna = service.extractDNA({ title: '纯文本标题', body: '' });
      expect(dna.hasQuestionTitle).toBe(false);
      expect(dna.hasNumberTitle).toBe(false);
      expect(dna.hasEmoji).toBe(false);
    });

    it('tags 缺失时回退 hashtags；两者皆无 → 空数组', () => {
      expect(service.extractDNA({ hashtags: ['#x'] }).hashTagCount).toBe(1);
      expect(service.extractDNA({}).hashTagCount).toBe(0);
    });

    it('contentType/platform/style 缺省 → video/douyin/default', () => {
      const dna = service.extractDNA({ title: 't', body: 'b' });
      expect(dna.contentType).toBe('video');
      expect(dna.platform).toBe('douyin');
      expect(dna.style).toBe('default');
    });
  });

  describe('updateDNAWeights（占位实现）', () => {
    it('正常内容 → 不抛错（日志占位）', async () => {
      await expect(service.updateDNAWeights('c-1', { title: 't' })).resolves.toBeUndefined();
    });

    it('extractDNA 抛错 → catch 兜底不冒泡', async () => {
      await expect(
        service.updateDNAWeights('c-1', { title: 123 as unknown as string }),
      ).resolves.toBeUndefined();
    });
  });

  it('getTopDNA → 空数组（归因下线占位）', async () => {
    await expect(service.getTopDNA()).resolves.toEqual([]);
  });
});