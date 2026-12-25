/**
 * 视频脚本模板集（Task 33 SubTask 33.4）
 *
 * 提供短视频/长视频的脚本结构模板，包含分镜、时长、字幕、音效建议。
 * 适用于口播、Vlog、教程、产品评测、剧情等类型。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.4
 * 截止时间：2026-07-16
 */
import { fillTemplate } from './prompt-templates';

export interface VideoScriptScene {
  /** 镜头序号 */
  index: number;
  /** 时长（秒） */
  duration: number;
  /** 场景描述 */
  scene: string;
  /** 画面建议 */
  visual: string;
  /** 字幕/口播 */
  subtitle: string;
  /** 音效/BGM 建议 */
  audio: string;
}

export interface VideoScriptTemplate {
  /** 模板 ID */
  id: string;
  /** 模板名称 */
  name: string;
  /** 视频类型 */
  type: 'short' | 'long' | 'voiceover' | 'vlog' | 'tutorial' | 'review' | 'story';
  /** 总时长（秒） */
  totalDuration: number;
  /** 适用场景描述 */
  description: string;
  /** 分镜列表 */
  scenes: VideoScriptScene[];
  /** 模板说明（含占位符） */
  notes: string;
}

/** 30 秒短视频口播脚本模板 */
export const shortVoiceover30s: VideoScriptTemplate = {
  id: 'short-voiceover-30s',
  name: '30秒口播短视频',
  type: 'short',
  totalDuration: 30,
  description: '适用于知识分享、产品种草、观点输出的 30 秒口播脚本',
  notes: '开头 3 秒必须抓住注意力，主体 20 秒输出价值，结尾 7 秒引导互动',
  scenes: [
    {
      index: 1,
      duration: 3,
      scene: '开头钩子',
      visual: '正面对镜，眼神坚定，可配合手势',
      subtitle: '{{hook}}',
      audio: '轻快 BGM 进入，音量 20%',
    },
    {
      index: 2,
      duration: 5,
      scene: '痛点引入',
      visual: '近景，表情认真',
      subtitle: '{{painPoint}}',
      audio: 'BGM 保持',
    },
    {
      index: 3,
      duration: 15,
      scene: '解决方案',
      visual: '中景，可配合道具或画面切换',
      subtitle: '{{solution}}',
      audio: 'BGM 保持，关键处可加音效',
    },
    {
      index: 4,
      duration: 7,
      scene: '行动号召',
      visual: '正面对镜，微笑，手指引导点赞关注',
      subtitle: '{{cta}}',
      audio: 'BGM 音量渐升至 40%',
    },
  ],
};

/** 60 秒产品评测脚本模板 */
export const productReview60s: VideoScriptTemplate = {
  id: 'product-review-60s',
  name: '60秒产品评测',
  type: 'review',
  totalDuration: 60,
  description: '适用于产品开箱、功能演示、使用体验的 60 秒评测脚本',
  notes: '结构：开箱悬念(5s) + 外观展示(10s) + 功能演示(25s) + 使用体验(10s) + 总结推荐(10s)',
  scenes: [
    {
      index: 1,
      duration: 5,
      scene: '开箱悬念',
      visual: '产品包装特写，缓慢拆开',
      subtitle: '{{openingHook}}',
      audio: '悬念感 BGM',
    },
    {
      index: 2,
      duration: 10,
      scene: '外观展示',
      visual: '多角度展示产品外观，配合细节特写',
      subtitle: '{{appearance}}',
      audio: 'BGM 切换为轻快节奏',
    },
    {
      index: 3,
      duration: 25,
      scene: '功能演示',
      visual: '实际操作演示，分 2-3 个核心功能',
      subtitle: '{{features}}',
      audio: 'BGM 保持，操作处加提示音',
    },
    {
      index: 4,
      duration: 10,
      scene: '使用体验',
      visual: '真人使用场景，表情反馈',
      subtitle: '{{experience}}',
      audio: 'BGM 情绪渐暖',
    },
    {
      index: 5,
      duration: 10,
      scene: '总结推荐',
      visual: '产品全景 + 评分卡片',
      subtitle: '{{summary}}',
      audio: 'BGM 收尾，引导关注音效',
    },
  ],
};

/** Vlog 日常脚本模板 */
export const vlogDailyTemplate: VideoScriptTemplate = {
  id: 'vlog-daily',
  name: 'Vlog 日常记录',
  type: 'vlog',
  totalDuration: 90,
  description: '适用于生活记录、旅行 Vlog、日常分享的 90 秒脚本',
  notes: 'Vlog 重在氛围与节奏，画面为主、口播为辅，配乐是灵魂',
  scenes: [
    {
      index: 1,
      duration: 8,
      scene: '氛围开场',
      visual: '环境空镜，晨光/日落/城市街景',
      subtitle: '{{morningMood}}',
      audio: '氛围 BGM 进入',
    },
    {
      index: 2,
      duration: 15,
      scene: '准备出发',
      visual: '整理物品、出门、交通',
      subtitle: '{{prep}}',
      audio: 'BGM 节奏加快',
    },
    {
      index: 3,
      duration: 30,
      scene: '主体事件',
      visual: '核心活动记录，多角度剪辑',
      subtitle: '{{mainActivity}}',
      audio: '现场音 + BGM 混音',
    },
    {
      index: 4,
      duration: 20,
      scene: '感受分享',
      visual: '对镜口播或旁白',
      subtitle: '{{feeling}}',
      audio: 'BGM 情绪回落',
    },
    {
      index: 5,
      duration: 17,
      scene: '收尾',
      visual: '夜景/归途/夕阳',
      subtitle: '{{ending}}',
      audio: 'BGM 渐弱收尾',
    },
  ],
};

/** 教程类脚本模板 */
export const tutorialTemplate: VideoScriptTemplate = {
  id: 'tutorial',
  name: '教程类视频',
  type: 'tutorial',
  totalDuration: 120,
  description: '适用于技能教学、软件操作、DIY 教程的 2 分钟脚本',
  notes: '教程类需清晰的步骤划分，每步骤配字幕说明，避免跳步',
  scenes: [
    {
      index: 1,
      duration: 10,
      scene: '成果展示',
      visual: '先展示最终成品/效果',
      subtitle: '{{finalResult}}',
      audio: '轻快 BGM',
    },
    {
      index: 2,
      duration: 10,
      scene: '准备说明',
      visual: '展示所需工具/素材',
      subtitle: '{{preparation}}',
      audio: 'BGM 保持',
    },
    {
      index: 3,
      duration: 30,
      scene: '步骤一',
      visual: '操作演示 + 屏幕标注',
      subtitle: '{{step1}}',
      audio: '操作音效',
    },
    {
      index: 4,
      duration: 30,
      scene: '步骤二',
      visual: '操作演示 + 屏幕标注',
      subtitle: '{{step2}}',
      audio: '操作音效',
    },
    {
      index: 5,
      duration: 25,
      scene: '步骤三',
      visual: '操作演示 + 屏幕标注',
      subtitle: '{{step3}}',
      audio: '操作音效',
    },
    {
      index: 6,
      duration: 15,
      scene: '总结与提示',
      visual: '成品展示 + 注意事项',
      subtitle: '{{tips}}',
      audio: 'BGM 收尾',
    },
  ],
};

/** 所有视频脚本模板列表 */
export const videoScriptTemplates: VideoScriptTemplate[] = [
  shortVoiceover30s,
  productReview60s,
  vlogDailyTemplate,
  tutorialTemplate,
];

/** 按 ID 获取视频脚本模板 */
export function getVideoScriptTemplateById(id: string): VideoScriptTemplate | undefined {
  return videoScriptTemplates.find((t) => t.id === id);
}

/** 按类型筛选视频脚本模板 */
export function getVideoScriptTemplatesByType(type: VideoScriptTemplate['type']): VideoScriptTemplate[] {
  return videoScriptTemplates.filter((t) => t.type === type);
}

/** 填充视频脚本模板的字幕占位符 */
export function fillVideoScriptSubtitle(subtitle: string, vars: Record<string, string>): string {
  return fillTemplate(subtitle, vars);
}
