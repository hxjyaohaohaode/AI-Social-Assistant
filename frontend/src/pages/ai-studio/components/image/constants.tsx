import React from 'react';
import { UserOutlined, EnvironmentOutlined, SwapOutlined, EditOutlined } from '@ant-design/icons';

/**
 * 图片生成页面常量定义。
 *
 * 设计意图：从 image.tsx 提取，保持主文件 ≤300 行（设计规范 4.1 代码质量底线）。
 * 四种模式覆盖 Task 12 全部场景：
 * - fixed-character: 固定人物 → 图生图
 * - fixed-scene: 固定场景 → 图生图
 * - character-scene-mix: 人物×场景随机搭配 → 批量 N×M 图生图
 * - random: 完全随机 → 纯文生图
 */
export type ImageGenerationMode =
  | 'fixed-character'
  | 'fixed-scene'
  | 'character-scene-mix'
  | 'random';

export interface ImageModeOption {
  value: ImageGenerationMode;
  label: React.ReactNode;
  desc: string;
  /** 对应后端 generationMode */
  backendMode: 'text2image' | 'image2image';
}

export const imageModeOptions: ImageModeOption[] = [
  {
    value: 'fixed-character',
    label: <><UserOutlined style={{ marginRight: 6 }} />固定人物</>,
    desc: '选择人物素材 + 描述场景',
    backendMode: 'image2image',
  },
  {
    value: 'fixed-scene',
    label: <><EnvironmentOutlined style={{ marginRight: 6 }} />固定场景</>,
    desc: '选择场景素材 + 描述人物',
    backendMode: 'image2image',
  },
  {
    value: 'character-scene-mix',
    label: <><SwapOutlined style={{ marginRight: 6 }} />人物+场景</>,
    desc: 'N 人物 × M 场景 批量生成',
    backendMode: 'image2image',
  },
  {
    value: 'random',
    label: <><EditOutlined style={{ marginRight: 6 }} />完全随机</>,
    desc: '纯文生图，无参考图',
    backendMode: 'text2image',
  },
];

export const ratioOptions = [
  { value: '1:1', label: '1:1 方形' },
  { value: '9:16', label: '9:16 竖版（抖音封面）' },
  { value: '3:4', label: '3:4 竖版（小红书）' },
  { value: '16:9', label: '16:9 横版（B站封面）' },
  { value: '4:3', label: '4:3 标准横版' },
  { value: '3:2', label: '3:2 摄影比例' },
  { value: '2:3', label: '2:3 竖版摄影' },
];

/**
 * 批量生成进度状态。
 *
 * 用于 character-scene-mix 模式下 N×M 组合的批量生成进度追踪：
 * - total: 总组合数 (N × M)
 * - completed: 已完成数（含成功和失败）
 * - succeeded: 成功数
 * - failed: 失败数
 * - currentCombo: 当前正在生成的组合描述（如 "人物A × 场景B"）
 */
export interface BatchProgress {
  total: number;
  completed: number;
  succeeded: number;
  failed: number;
  currentCombo?: string;
}
