/**
 * 审核中心常量定义（从 index.tsx 抽离）
 *
 * 主文件 ≤300 行合规（设计规范要求）。
 */

/** 内容类型筛选选项 */
export type ContentTypeFilter = 'all' | 'image' | 'video' | 'article';
/** 紧急程度筛选选项 */
export type UrgencyFilter = 'all' | 'normal' | 'urgent';

/** 内容类型筛选 Segmented 选项 */
export const FILTER_TYPE_OPTIONS: { label: string; value: ContentTypeFilter }[] = [
    { label: '全部', value: 'all' },
    { label: '图片', value: 'image' },
    { label: '视频', value: 'video' },
    { label: '文章', value: 'article' },
];

/** 平台筛选 Select 选项 */
export const FILTER_PLATFORM_OPTIONS: { label: string; value: string }[] = [
    { label: '全部平台', value: 'all' },
    { label: '抖音', value: 'douyin' },
    { label: '小红书', value: 'xiaohongshu' },
    { label: '视频号', value: 'wechat_channel' },
    { label: 'B站', value: 'bilibili' },
];

/** 紧急程度筛选 Select 选项 */
export const FILTER_URGENCY_OPTIONS: { label: string; value: UrgencyFilter }[] = [
    { label: '全部紧急度', value: 'all' },
    { label: '常规', value: 'normal' },
    { label: '紧急 (>24h)', value: 'urgent' },
];

/** 判断任务是否紧急（提交时间 > 24h 视为紧急） */
export const isUrgentTask = (createdAt: string): boolean => {
    const ageHours = (Date.now() - new Date(createdAt).getTime()) / 3600000;
    return ageHours > 24;
};

/** 根据筛选条件过滤任务列表（从主组件抽离的纯函数） */
export const filterReviewTasks = <T extends { platform: string; createdAt: string; metadata?: Record<string, unknown> }>(
    tasks: T[],
    filterType: ContentTypeFilter,
    filterPlatform: string,
    filterUrgency: UrgencyFilter,
): T[] => {
    return tasks.filter((task) => {
        // 内容类型筛选（基于 metadata.mediaType 推断）
        if (filterType !== 'all') {
            const mediaType = task.metadata?.mediaType as string | undefined;
            if (filterType === 'image' && mediaType !== 'image') return false;
            if (filterType === 'video' && mediaType !== 'video') return false;
            if (filterType === 'article' && mediaType !== undefined) return false;
        }
        // 平台筛选
        if (filterPlatform !== 'all' && task.platform !== filterPlatform) return false;
        // 紧急程度筛选
        if (filterUrgency !== 'all') {
            const isUrgent = isUrgentTask(task.createdAt);
            if (filterUrgency === 'urgent' && !isUrgent) return false;
            if (filterUrgency === 'normal' && isUrgent) return false;
        }
        return true;
    });
};
