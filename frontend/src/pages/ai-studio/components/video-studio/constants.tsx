import React from 'react';
import {
  ThunderboltOutlined, SoundOutlined, ReadOutlined, MessageOutlined,
  VideoCameraOutlined, HeartOutlined, FileTextOutlined, ScheduleOutlined,
  RobotOutlined,
} from '@ant-design/icons';

/**
 * AI 视频工作室常量定义
 *
 * 设计意图：将平台选项、风格选项、TTS 音色、时长选项等配置抽离为独立模块，
 * 便于主组件聚焦状态管理与布局组合，同时支持未来扩展（如新增平台只需改此处）。
 */

export const PLATFORM_OPTIONS = [
  { value: 'douyin', label: '抖音', icon: <SoundOutlined />, ratio: '9:16', maxDuration: 300 },
  { value: 'xiaohongshu', label: '小红书', icon: <ReadOutlined />, ratio: '3:4', maxDuration: 300 },
  { value: 'wechat_channel', label: '视频号', icon: <MessageOutlined />, ratio: '16:9', maxDuration: 1800 },
];

export const STYLE_OPTIONS = [
  { value: 'fast_paced', label: <span><ThunderboltOutlined style={{ marginRight: 4 }} />快节奏</span>, desc: '高能量、快速切换' },
  { value: 'storytelling', label: <span><VideoCameraOutlined style={{ marginRight: 4 }} />叙事风</span>, desc: '电影感、故事性' },
  { value: 'trending', label: '热门风', desc: '流行元素、吸睛' },
  { value: 'professional', label: '专业风', desc: '商务、稳重' },
  { value: 'emotional', label: <span><HeartOutlined style={{ marginRight: 4 }} />情感风</span>, desc: '温暖、共鸣' },
];

export const TTS_VOICES = [
  { value: 'zh-CN-female', label: '晓晓 (女)' },
  { value: 'zh-CN-male', label: '云希 (男)' },
  { value: 'zh-CN-xiaoyi', label: '晓伊 (女)' },
  { value: 'zh-CN-yunjian', label: '云健 (男)' },
];

export const DURATION_OPTIONS = [
  { value: 15, label: '15秒 - 极短视频' },
  { value: 30, label: '30秒 - 短视频' },
  { value: 60, label: '60秒 - 中视频' },
  { value: 120, label: '120秒 - 长视频' },
];

export const STEP_ICONS: Record<string, React.ReactNode> = {
  copywriting: <FileTextOutlined />,
  'storyboard-planning': <ScheduleOutlined />,
  'content-generation': <RobotOutlined />,
};
