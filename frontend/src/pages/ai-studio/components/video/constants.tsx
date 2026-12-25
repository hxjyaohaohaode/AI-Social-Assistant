import React from 'react';
import { EditOutlined, PictureOutlined, VideoCameraOutlined } from '@ant-design/icons';

/**
 * 视频生成页面常量定义。
 *
 * 从 video.tsx 提取，主文件 ≤300 行合规（设计规范要求）。
 */

export const generationModes = [
  { value: 'text2video', label: <><EditOutlined style={{ marginRight: 6 }} />文生视频</>, desc: '输入文字描述生成视频' },
  { value: 'image2video', label: <><PictureOutlined style={{ marginRight: 6 }} />图生视频</>, desc: '上传图片作为首帧生成视频' },
  { value: 'video2video', label: <><VideoCameraOutlined style={{ marginRight: 6 }} />视频生视频</>, desc: '基于参考视频生成新视频' },
];

export const ratioOptions = [
  { value: '9:16', label: '9:16 竖版（抖音/快手）' },
  { value: '3:4', label: '3:4 竖版（小红书）' },
  { value: '16:9', label: '16:9 横版（B站/YouTube）' },
  { value: '1:1', label: '1:1 方形（微信视频号）' },
  { value: '4:3', label: '4:3 标准横版' },
];

export const durationOptions = [
  { value: 5, label: '5秒 - 快速预览' },
  { value: 10, label: '10秒 - 短视频' },
  { value: 15, label: '15秒 - 标准短视频' },
  { value: 30, label: '30秒 - 中长视频（自动分段）' },
  { value: 60, label: '60秒 - 长视频（自动分段）' },
  { value: 120, label: '120秒 - 超长视频（自动分段）' },
];

export const modeOptions = [
  { value: 'std', label: '标准模式 (720P)', desc: '生成速度快，适合预览' },
  { value: 'pro', label: '高品质模式 (1080P)', desc: '画质更精细，适合发布' },
];
