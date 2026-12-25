import React from 'react';
import { FileTextOutlined, VideoCameraOutlined, PictureOutlined } from '@ant-design/icons';

/**
 * 发布页面常量与工具函数。
 *
 * 从 publish.tsx 提取，主文件 ≤300 行合规（设计规范要求）。
 */

export const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '微信视频号',
  bilibili: 'B站',
};

/**
 * 平台颜色映射：均经过灰度调和，符合设计规范纯硬色禁令。
 * - 抖音：珊瑚红（#C73E3E）
 * - 小红书：柔和红（#E85D5D）
 * - 视频号：深青绿（#3D7A6E）
 * - B站：柔和粉蓝（#4A6FA5）
 */
export const platformColors: Record<string, string> = {
  douyin: '#C73E3E',
  xiaohongshu: '#E85D5D',
  wechat_channel: '#3D7A6E',
  bilibili: '#4A6FA5',
};

/** 根据内容类型返回对应图标 */
export const getContentTypeIcon = (contentType?: string): React.ReactNode => {
  switch (contentType) {
    case 'video': return <VideoCameraOutlined />;
    case 'image': return <PictureOutlined />;
    default: return <FileTextOutlined />;
  }
};

/** 内容类型中文标签 */
export const contentTypeLabel = (contentType?: string): string => {
  switch (contentType) {
    case 'video': return '视频';
    case 'image': return '图片';
    default: return '文章';
  }
};
