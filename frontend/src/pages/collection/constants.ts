/**
 * 采集模块常量定义。
 *
 * 从 search.tsx 提取，主文件 ≤300 行合规（设计规范要求）。
 * 抖音色 #161823 为品牌深色（非纯黑），已做灰度调和。
 */
import type { CozePlatform } from '@/services/sprite-assistant';

export interface PlatformOption {
  value: CozePlatform;
  label: string;
  color: string;
}

export const PLATFORM_OPTIONS: PlatformOption[] = [
  { value: 'xiaohongshu', label: '小红书', color: '#FF2442' },
  { value: 'douyin', label: '抖音', color: '#161823' },
  { value: 'web', label: '网络热点', color: '#4A6FA5' },
];

export const PLATFORM_LABEL_MAP: Record<CozePlatform, string> = {
  xiaohongshu: '小红书',
  douyin: '抖音',
  web: '网络热点',
};
