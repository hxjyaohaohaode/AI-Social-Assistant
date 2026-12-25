/**
 * 智能素材库 — 静态常量定义。
 *
 * 设计意图：
 *   将页面级常量（类型选项/来源映射/图标映射）从主组件中抽离，
 *   便于在多个子组件（AssetCard / AssetFilterBar）间共享，
 *   遵循单一职责原则。
 *
 * 信息时效：截至 2026-07-23
 */
import type React from 'react';
import type {
    SmartAssetType,
    AssetTagType,
    ClusterType,
} from '@/services/smart-asset';
import Icon from '@/components/Icon';

/** 类型筛选 Segmented 选项 */
export const TYPE_OPTIONS: { label: string; value: 'all' | SmartAssetType }[] = [
    { label: '全部', value: 'all' },
    { label: '图片', value: 'image' },
    { label: '视频', value: 'video' },
];

/** 来源中文映射（与后端 SmartAssetSource 一致） */
export const SOURCE_LABELS: Record<string, string> = {
    upload: '本地上传',
    ai_generated: 'AI 生成',
    imported: '导入',
};

/** 类型图标映射（无 Emoji，使用 Lucide SVG，遵循第五章 5.2 高质量 SVG 要求） */
export const TYPE_ICON: Record<SmartAssetType, React.ComponentProps<typeof Icon>['name']> = {
    image: 'Image',
    video: 'Video',
};

/** 批量打标签可选项（与后端 AssetTagType 11 维一致） */
export const TAG_TYPE_OPTIONS: { value: AssetTagType; label: string }[] = [
    { value: 'person', label: '人物' },
    { value: 'scene', label: '场景' },
    { value: 'action', label: '动作' },
    { value: 'prop', label: '道具' },
    { value: 'emotion', label: '情绪' },
    { value: 'brand', label: '品牌' },
    { value: 'time', label: '时间' },
    { value: 'light', label: '光线' },
    { value: 'composition', label: '构图' },
    { value: 'style', label: '风格' },
    { value: 'custom', label: '自定义' },
];

/** 卡片错落高度基准值（依据索引 % 3 微调，避免千卡一面） */
export const CARD_BASE_HEIGHT = 200;
export const CARD_HEIGHT_STEP = 40;

/**
 * 标签维度颜色映射（柔和的语义色，遵循色彩系统）。
 * 详情页 / 标签管理页 / StepByStepMode 共享同一份色彩定义，
 * 避免多份重复定义产生色彩漂移。
 */
export const TAG_COLOR: Record<AssetTagType, string> = {
    person: '#4A6FA5',
    scene: '#3D7A6E',
    action: '#8B6210',
    prop: '#6B5B95',
    emotion: '#D4A574',
    brand: '#5B7DB1',
    time: '#6B6A66',
    light: '#D4A574',
    composition: '#6B5B95',
    style: '#3D7A6E',
    custom: '#8E8D89',
};

/**
 * 标签维度图标映射（Lucide SVG，与 TAG_COLOR 配对使用）。
 * 详情页 / 标签管理页共享。
 */
export const TAG_ICON: Record<AssetTagType, React.ComponentProps<typeof Icon>['name']> = {
    person: 'User',
    scene: 'MapPin',
    action: 'Activity',
    prop: 'Shirt',
    emotion: 'Smile',
    brand: 'ShoppingBag',
    time: 'Clock',
    light: 'Sun',
    composition: 'LayoutGrid',
    style: 'Palette',
    custom: 'Tag',
};

/** 标签维度筛选 Segmented 选项（11 维 + 全部，用于标签管理页） */
export const TAG_DIMENSION_OPTIONS: Array<{ label: string; value: 'all' | AssetTagType }> = [
    { label: '全部', value: 'all' },
    { label: '人物', value: 'person' },
    { label: '场景', value: 'scene' },
    { label: '动作', value: 'action' },
    { label: '道具', value: 'prop' },
    { label: '情绪', value: 'emotion' },
    { label: '品牌', value: 'brand' },
    { label: '时间', value: 'time' },
    { label: '光线', value: 'light' },
    { label: '构图', value: 'composition' },
    { label: '风格', value: 'style' },
    { label: '自定义', value: 'custom' },
];

/** 聚类类型筛选 Segmented 选项 */
export const CLUSTER_TYPE_OPTIONS: Array<{ label: string; value: 'all' | ClusterType }> = [
    { label: '全部', value: 'all' },
    { label: '人物 IP', value: 'person_ip' },
    { label: '场景组', value: 'scene_group' },
    { label: '风格组', value: 'style_group' },
];

/** 聚类类型颜色映射 */
export const CLUSTER_COLOR: Record<ClusterType, string> = {
    person_ip: '#4A6FA5',
    scene_group: '#3D7A6E',
    style_group: '#6B5B95',
};

/** 聚类类型图标 */
export const CLUSTER_ICON: Record<ClusterType, React.ComponentProps<typeof Icon>['name']> = {
    person_ip: 'User',
    scene_group: 'MapPin',
    style_group: 'Palette',
};

/** 允许的图片 MIME 类型（上传页 detectType 使用） */
export const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

/** 允许的视频 MIME 类型（上传页 detectType 使用） */
export const VIDEO_MIMES = new Set(['video/mp4', 'video/quicktime']);

/** 单文件最大字节数（500MB，上传页校验使用） */
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
