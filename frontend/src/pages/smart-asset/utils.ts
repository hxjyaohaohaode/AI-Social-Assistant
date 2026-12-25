/**
 * 智能素材库 — 通用工具函数
 *
 * 设计意图：
 *   - 集中放置素材模块共用的纯函数，避免重复代码
 *   - 所有函数均为纯函数，无副作用，便于测试
 *
 * 信息时效：截至 2026-07-23
 */
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import type {
    AssetTagType,
    SmartAssetTag,
    SmartAssetType,
    RecycleBinItem,
} from '@/services/smart-asset';
import { IMAGE_MIMES, VIDEO_MIMES } from './constants';

/**
 * 从 catch 捕获的未知类型错误中提取人类可读的错误信息。
 *
 * 设计意图：
 *   - axios 错误结构：err.response.data.message（后端业务错误）
 *   - 原生 Error：err.message
 *   - 字符串错误：直接返回
 *   - 其他未知结构：返回兜底文案
 *
 * @param err catch 块中的 unknown 类型错误对象
 * @returns 适合展示给用户的错误信息字符串
 */
export const extractErr = (err: unknown): string => {
    if (typeof err === 'string') return err;
    if (err instanceof Error) return err.message;
    const e = err as { response?: { data?: { message?: string } }; message?: string };
    return e.response?.data?.message || e.message || '未知错误';
};

/**
 * 按标签维度（tagType）对标签数组分组。
 *
 * 设计意图：
 *   - 详情页 / 标签管理页都需要按 11 维分组，抽离为纯函数避免重复 useMemo
 *   - 返回值始终包含全部 11 个 key，未命中的为空数组，便于消费方遍历
 *
 * @param tags 标签数组（可能为空）
 * @returns 按 AssetTagType 分组的字典
 */
export const groupTagsByType = (
    tags: SmartAssetTag[],
): Record<AssetTagType, SmartAssetTag[]> => {
    const groups: Record<AssetTagType, SmartAssetTag[]> = {
        person: [], scene: [], action: [], prop: [], emotion: [],
        brand: [], time: [], light: [], composition: [], style: [], custom: [],
    };
    for (const tag of tags) {
        groups[tag.tagType]?.push(tag);
    }
    return groups;
};

/**
 * 计算回收站项的剩余天数。
 *
 * 业务规则：到期天数 = ceil((expireAt - now) / 1 day)；负值归零。
 *
 * @param expireAt ISO 字符串
 * @param now 当前时间（注入便于测试，默认 dayjs()）
 */
export const calcRemainingDays = (expireAt: string, now: Dayjs = dayjs()): number => {
    const expire = dayjs(expireAt);
    const diffHours = expire.diff(now, 'hour', true);
    if (diffHours <= 0) return 0;
    return Math.ceil(diffHours / 24);
};

/**
 * 剩余天数对应的颜色与文案（用于回收站角标）。
 *
 * 设计意图：
 *   - ≤0 已过期：珊瑚红
 *   - ≤3 即将过期：珊瑚红
 *   - ≤7 警戒期：琥珀
 *   - 其余：中性灰
 */
export const getExpiryStatus = (remainDays: number): { color: string; label: string } => {
    if (remainDays <= 0) return { color: '#C73E3E', label: '已过期' };
    if (remainDays <= 3) return { color: '#C73E3E', label: `${remainDays} 天后过期` };
    if (remainDays <= 7) return { color: '#8B6210', label: `${remainDays} 天后过期` };
    return { color: '#6B6A66', label: `${remainDays} 天后过期` };
};

/**
 * 从回收站项的 originalData 字段中提取素材快照信息。
 *
 * 设计意图：
 *   - 软删除后后端只保留 originalData JSON 快照，前端需要从中读出缩略图/类型用于展示
 *   - 类型字段缺失时默认 image（避免空值导致渲染异常）
 */
export const extractRecycleSnapshot = (
    item: RecycleBinItem,
): {
    filePath: string | null;
    thumbnailPath: string | null;
    type: 'image' | 'video';
    fileName?: string;
} => {
    const data = (item.originalData ?? {}) as Record<string, unknown>;
    return {
        filePath: (data.filePath as string) ?? null,
        thumbnailPath: (data.thumbnailPath as string) ?? null,
        type: (data.type as string) === 'video' ? 'video' : 'image',
        fileName: data.fileName as string | undefined,
    };
};

/**
 * 依据 MIME 类型自动识别素材类型（上传页使用）。
 *
 * @returns 'image' / 'video' / null（不支持的类型）
 */
export const detectType = (mime: string): SmartAssetType | null => {
    if (IMAGE_MIMES.has(mime)) return 'image';
    if (VIDEO_MIMES.has(mime)) return 'video';
    return null;
};
