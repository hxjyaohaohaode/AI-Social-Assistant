import { Injectable, Logger } from '@nestjs/common';

const DOUYIN_BANNED_WORDS = [
  '最', '第一', '国家级', '世界级', '最佳', '最优',
  '最先进', '最大', '最高', '极品', '顶级', '独家',
  '唯一', '首选', '绝对', '万能', '100%', '包治',
  '秒杀', '抢爆', '脱销', '王', '霸', '领航者',
];

const XIAOHONGSHU_BANNED_WORDS = [
  '最', '第一', '国家级', '最佳', '最优', '顶级',
  '独家', '唯一', '首选', '绝对', '万能', '100%',
  '包治', '秒杀', '抢爆', '王', '霸', '领航者',
  '加微信', '微信号', '私聊', '转账', '红包',
];

/** 视频号违禁词：参考微信内容规范，覆盖绝对化用语、导流、医疗、金融等领域 */
const WECHAT_CHANNEL_BANNED_WORDS = [
  '最', '第一', '国家级', '世界级', '最佳',
  '最优', '顶级', '极品', '独家', '唯一',
  '首选', '绝对', '万能', '100%', '包治',
  '秒杀', '抢爆', '脱销', '王者', '霸主',
  '领航者', '加微信', '微信号', '私聊', '转账',
  '红包', '扫码', '加我', '神药', '偏方',
  '内幕', '稳赚',
];

@Injectable()
export class ContentCheckService {
  private readonly logger = new Logger(ContentCheckService.name);

  async check(
    content: { title?: string; body?: string; hashtags?: string[] },
    platform: string,
  ): Promise<{ passed: boolean; violations: string[] }> {
    const violations: string[] = [];
    const textToCheck = [content.title || '', content.body || '', ...(content.hashtags || [])].join(' ');

    const bannedWords =
      platform === 'douyin'
        ? DOUYIN_BANNED_WORDS
        : platform === 'xiaohongshu'
          ? XIAOHONGSHU_BANNED_WORDS
          : platform === 'wechat_channel'
            ? WECHAT_CHANNEL_BANNED_WORDS
            : [];

    for (const word of bannedWords) {
      if (textToCheck.includes(word)) {
        violations.push(`包含违禁词: "${word}"`);
      }
    }

    if (platform === 'xiaohongshu' && content.title && content.title.length > 20) {
      violations.push('小红书标题不能超过20字');
    }

    if (platform === 'douyin' && content.title && content.title.length > 55) {
      violations.push('抖音标题不能超过55字');
    }

    if (platform === 'wechat_channel' && content.title && content.title.length > 30) {
      violations.push('视频号标题不能超过30字');
    }

    return {
      passed: violations.length === 0,
      violations,
    };
  }
}
