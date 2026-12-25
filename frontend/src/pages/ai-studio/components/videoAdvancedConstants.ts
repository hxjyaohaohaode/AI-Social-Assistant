import type { SubtitleStyleParams } from '@/types/ai';

/**
 * 视频高级参数配置常量与类型（Task 13 SubTask 13.4）
 *
 * 设计意图：将帧率/分辨率/转场/字幕等选项常量与 Value 类型从
 *   VideoAdvancedSettings 视图组件中抽离，便于在表单面板与 hook 中复用，
 *   并让视图组件聚焦交互渲染。
 */

export interface VideoAdvancedSettingsValue {
  /** 帧率 */
  fps?: number;
  /** 输出分辨率档位 */
  resolution?: '720p' | '1080p' | '4k';
  /** 字幕样式 */
  subtitleStyle?: SubtitleStyleParams;
  /** BGM 素材 ID */
  bgmAssetId?: string;
  /** 转场效果 */
  transition?: 'none' | 'fade' | 'slide' | 'zoom' | 'rotate';
  /** 片头素材 ID */
  introAssetId?: string;
  /** 片尾素材 ID */
  outroAssetId?: string;
}

export const fpsOptions = [
  { value: 24, label: '24 fps · 电影感' },
  { value: 30, label: '30 fps · 标准' },
  { value: 60, label: '60 fps · 流畅' },
];

export const resolutionOptions = [
  { value: '720p', label: '720p · 预览' },
  { value: '1080p', label: '1080p · 发布' },
  { value: '4k', label: '4K · 高清' },
];

export const transitionOptions = [
  { value: 'none', label: '无转场' },
  { value: 'fade', label: '淡入淡出' },
  { value: 'slide', label: '滑动' },
  { value: 'zoom', label: '缩放' },
  { value: 'rotate', label: '旋转' },
];

export const subtitlePositionOptions = [
  { value: 'bottom', label: '底部居中' },
  { value: 'top', label: '顶部居中' },
  { value: 'center', label: '中间居中' },
];

export const subtitleFontOptions = [
  { value: 'Noto Sans CJK SC', label: 'Noto Sans CJK SC（思源黑体）' },
  { value: 'Source Han Sans', label: 'Source Han Sans' },
  { value: 'SimHei', label: 'SimHei（黑体）' },
  { value: 'PingFang SC', label: 'PingFang SC（苹方）' },
  { value: 'Microsoft YaHei', label: 'Microsoft YaHei（微软雅黑）' },
];
