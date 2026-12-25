/**
 * 文案模板集（Task 33 SubTask 33.4）
 *
 * 提供各平台各类型的文案模板，使用 {{变量名}} 占位符。
 * 覆盖标题、正文、口播、分镜、标签、SEO 等类型。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.4
 * 截止时间：2026-07-16
 */
import { fillTemplate } from './prompt-templates';

export interface CaptionTemplate {
  /** 模板 ID */
  id: string;
  /** 模板名称 */
  name: string;
  /** 模板描述 */
  description: string;
  /** 文案类型 */
  type: 'title' | 'body' | 'voiceover' | 'storyboard' | 'tags' | 'seo';
  /** 适用平台 */
  platform: 'douyin' | 'xiaohongshu' | 'video_account' | 'universal';
  /** 模板内容 */
  template: string;
  /** 占位变量说明 */
  variables: Array<{ name: string; description: string }>;
}

/** 抖音爆款标题模板 */
export const douyinTitleTemplate: CaptionTemplate = {
  id: 'douyin-title',
  name: '抖音爆款标题',
  description: '适用于抖音的爆款标题生成模板，包含钩子+利益点+行动号召结构',
  type: 'title',
  platform: 'douyin',
  template: '{{hook}}！{{benefit}}，{{cta}}',
  variables: [
    { name: 'hook', description: '钩子词（如"震惊""99%的人不知道"）' },
    { name: 'benefit', description: '核心利益点' },
    { name: 'cta', description: '行动号召（如"赶紧收藏"）' },
  ],
};

/** 小红书种草正文模板 */
export const xiaohongshuBodyTemplate: CaptionTemplate = {
  id: 'xhs-body',
  name: '小红书种草正文',
  description: '小红书种草正文模板，包含产品卖点、使用效果和推荐语',
  type: 'body',
  platform: 'xiaohongshu',
  template: `姐妹们！{{product}}真的绝了！{{feature1}}
{{feature2}}
{{feature3}}

用了{{duration}}，{{effect}}

真心推荐给{{target}}的姐妹！
${'``'}
{{tags}}`,
  variables: [
    { name: 'product', description: '产品名称' },
    { name: 'feature1', description: '卖点 1' },
    { name: 'feature2', description: '卖点 2' },
    { name: 'feature3', description: '卖点 3' },
    { name: 'duration', description: '使用时长' },
    { name: 'effect', description: '使用效果' },
    { name: 'target', description: '目标人群' },
    { name: 'tags', description: '话题标签' },
  ],
};

/** 视频口播脚本模板 */
export const voiceoverScriptTemplate: CaptionTemplate = {
  id: 'voiceover-script',
  name: '视频口播脚本',
  description: '通用视频口播脚本模板，按开头钩子→痛点→方案→效果→号召结构',
  type: 'voiceover',
  platform: 'universal',
  template: `【开头钩子 3 秒】
{{hook}}

【痛点引入 5 秒】
{{painPoint}}

【解决方案 15 秒】
{{solution}}

【效果展示 10 秒】
{{effect}}

【行动号召 5 秒】
{{cta}}`,
  variables: [
    { name: 'hook', description: '开头钩子（3 秒抓住注意力）' },
    { name: 'painPoint', description: '用户痛点' },
    { name: 'solution', description: '解决方案' },
    { name: 'effect', description: '效果展示' },
    { name: 'cta', description: '行动号召' },
  ],
};

/** 视频分镜脚本模板 */
export const storyboardTemplate: CaptionTemplate = {
  id: 'storyboard',
  name: '视频分镜脚本',
  description: '视频分镜脚本模板，包含镜头时长、画面、字幕、音效四要素',
  type: 'storyboard',
  platform: 'universal',
  template: `镜头 1（{{duration1}}秒）：{{scene1}}
画面：{{visual1}}
字幕：{{subtitle1}}
音效：{{audio1}}

镜头 2（{{duration2}}秒）：{{scene2}}
画面：{{visual2}}
字幕：{{subtitle2}}
音效：{{audio2}}

镜头 3（{{duration3}}秒）：{{scene3}}
画面：{{visual3}}
字幕：{{subtitle3}}
音效：{{audio3}}`,
  variables: [
    { name: 'duration1', description: '镜头 1 时长' },
    { name: 'scene1', description: '镜头 1 场景描述' },
    { name: 'visual1', description: '镜头 1 画面' },
    { name: 'subtitle1', description: '镜头 1 字幕' },
    { name: 'audio1', description: '镜头 1 音效' },
    { name: 'duration2', description: '镜头 2 时长' },
    { name: 'scene2', description: '镜头 2 场景描述' },
    { name: 'visual2', description: '镜头 2 画面' },
    { name: 'subtitle2', description: '镜头 2 字幕' },
    { name: 'audio2', description: '镜头 2 音效' },
    { name: 'duration3', description: '镜头 3 时长' },
    { name: 'scene3', description: '镜头 3 场景描述' },
    { name: 'visual3', description: '镜头 3 画面' },
    { name: 'subtitle3', description: '镜头 3 字幕' },
    { name: 'audio3', description: '镜头 3 音效' },
  ],
};

/** SEO 标签模板 */
export const seoTagsTemplate: CaptionTemplate = {
  id: 'seo-tags',
  name: 'SEO 标签集',
  description: 'SEO 标签集合模板，覆盖核心词、长尾词、话题标签三类',
  type: 'tags',
  platform: 'universal',
  template: `#{{mainKeyword}} #{{subKeyword1}} #{{subKeyword2}} #{{brandKeyword}} #{{longTail1}} #{{longTail2}}`,
  variables: [
    { name: 'mainKeyword', description: '主关键词' },
    { name: 'subKeyword1', description: '次关键词 1' },
    { name: 'subKeyword2', description: '次关键词 2' },
    { name: 'brandKeyword', description: '品牌关键词' },
    { name: 'longTail1', description: '长尾词 1' },
    { name: 'longTail2', description: '长尾词 2' },
  ],
};

/** 所有文案模板列表 */
export const captionTemplates: CaptionTemplate[] = [
  douyinTitleTemplate,
  xiaohongshuBodyTemplate,
  voiceoverScriptTemplate,
  storyboardTemplate,
  seoTagsTemplate,
];

/** 按类型筛选文案模板 */
export function getCaptionTemplatesByType(type: CaptionTemplate['type']): CaptionTemplate[] {
  return captionTemplates.filter((t) => t.type === type);
}

/** 按平台筛选文案模板 */
export function getCaptionTemplatesByPlatform(platform: CaptionTemplate['platform']): CaptionTemplate[] {
  return captionTemplates.filter((t) => t.platform === platform || t.platform === 'universal');
}

/** 填充文案模板（复用 prompt-templates 的 fillTemplate） */
export function fillCaptionTemplate(template: string, vars: Record<string, string>): string {
  return fillTemplate(template, vars);
}
