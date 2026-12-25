/**
 * 多平台 AI 适配 — 常量与元数据（任务3）
 *
 * 平台元数据：名称、图标颜色、字数限制、尺寸建议
 * 风格选项：抖音风/小红书风/视频号风/通用风/自定义
 *
 * 信息时效：截至 2026-07-19
 */
import type { AdaptPlatform, AdaptStyle } from '@/services/content';

/** 平台元数据（任务3.3 spec：尺寸建议 + 字数限制） */
export interface PlatformMeta {
  value: AdaptPlatform;
  label: string;
  /** 主题色（柔和色，规范 2.5） */
  color: string;
  /** 推荐尺寸 */
  size: string;
  /** 标题字数限制 */
  titleLimit: number;
  /** 正文字数限制 */
  bodyLimit: number;
  /** 封面建议 */
  coverTip: string;
}

/** 6 个平台元数据（任务3.2 spec） */
export const PLATFORM_METAS: PlatformMeta[] = [
  {
    value: 'douyin',
    label: '抖音',
    color: '#1A1A1E',
    size: '9:16',
    titleLimit: 55,
    bodyLimit: 300,
    coverTip: '竖版 9:16，强视觉冲击，封面文字≤8字',
  },
  {
    value: 'xiaohongshu',
    label: '小红书',
    color: '#E85D5D',
    size: '3:4',
    titleLimit: 20,
    bodyLimit: 1000,
    coverTip: '竖版 3:4，标题党 + emoji，封面 5 字内',
  },
  {
    value: 'wechat_channel',
    label: '视频号',
    color: '#6FAF9B',
    size: '9:16',
    titleLimit: 22,
    bodyLimit: 500,
    coverTip: '竖版 9:16，标题简洁，可加话题 #',
  },
  {
    value: 'bilibili',
    label: 'B站',
    color: '#5B7DB1',
    size: '16:9',
    titleLimit: 80,
    bodyLimit: 2000,
    coverTip: '横版 16:9，标题党 + 标签，封面信息密集',
  },
  {
    value: 'kuaishou',
    label: '快手',
    color: '#D4A574',
    size: '9:16',
    titleLimit: 50,
    bodyLimit: 300,
    coverTip: '竖版 9:16，接地气，封面文字大',
  },
  {
    value: 'weibo',
    label: '微博',
    color: '#E85D5D',
    size: '1:1',
    titleLimit: 140,
    bodyLimit: 2000,
    coverTip: '方形 1:1，话题 #开头，配 1-9 图',
  },
];

/** 风格选项（任务3.2 spec） */
export interface StyleOption {
  value: AdaptStyle;
  label: string;
  description: string;
}

export const STYLE_OPTIONS: StyleOption[] = [
  { value: 'douyin', label: '抖音风', description: '短平快，强节奏，钩子前置' },
  { value: 'xiaohongshu', label: '小红书风', description: '生活化，emoji + 话题' },
  { value: 'wechat_channel', label: '视频号风', description: '正式克制，深度内容' },
  { value: 'general', label: '通用风', description: '平衡各平台，安全选项' },
  { value: 'custom', label: '自定义', description: '由用户自行调整' },
];

/** 默认选中的平台（任务3.3 spec：3 平台版本） */
export const DEFAULT_SELECTED_PLATFORMS: AdaptPlatform[] = ['douyin', 'xiaohongshu', 'wechat_channel'];

/** 默认创意度（50 = 中等） */
export const DEFAULT_CREATIVITY = 50;

/** 平台 label 查找表 */
export const PLATFORM_LABEL_MAP: Record<AdaptPlatform, string> = PLATFORM_METAS.reduce(
  (acc, meta) => {
    acc[meta.value] = meta.label;
    return acc;
  },
  {} as Record<AdaptPlatform, string>,
);

/** 平台 meta 查找表 */
export const PLATFORM_META_MAP: Record<AdaptPlatform, PlatformMeta> = PLATFORM_METAS.reduce(
  (acc, meta) => {
    acc[meta.value] = meta;
    return acc;
  },
  {} as Record<AdaptPlatform, PlatformMeta>,
);
