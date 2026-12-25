/**
 * 灵活模式常量（语义化创作）
 *
 * 设计意图：将 AI 模型选项与控制方式选项从 FlexibleMode 视图中抽离，
 *   便于后续在参数面板或预设中复用，且让视图聚焦交互。
 */

/** AI 模型选项（灵活模式可选更多模型） */
export const FLEXIBLE_MODEL_OPTIONS = [
  { label: 'Seedream（图片，质量优先）', value: 'seedream' },
  { label: 'Flux（图片，速度优先）', value: 'flux' },
  { label: 'Kling（视频，运动流畅）', value: 'kling' },
  { label: 'Runway（视频，电影感）', value: 'runway' },
  { label: 'DeepSeek（文案，逻辑严密）', value: 'deepseek' },
];

/** 控制方式选项 */
export const CONTROL_OPTIONS = [
  { label: '文生图（text2image）', value: 'text2image' },
  { label: '图生图（image2image）', value: 'image2image' },
  { label: 'ControlNet（精确控制）', value: 'controlnet' },
  { label: 'IP-Adapter（风格迁移）', value: 'ip-adapter' },
];
