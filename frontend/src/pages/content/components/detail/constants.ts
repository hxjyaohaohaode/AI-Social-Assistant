/**
 * 内容详情页常量定义。
 *
 * 从 detail.tsx 提取，主文件 ≤300 行合规（设计规范要求）。
 */

export const statusLabels: Record<string, string> = {
  draft: '草稿',
  pending_review: '待审核',
  published: '已发布',
  archived: '已归档',
};

export const typeLabels: Record<string, string> = {
  article: '文章',
  image: '图片',
  video: '视频',
  mixed: '混合',
};

export const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '微信视频号',
};

export const attributionTypeLabels: Record<string, string> = {
  content: '内容',
  ad: '广告',
  seo: '搜索',
  social: '社交',
  direct: '直接访问',
};

/** 归因类型→颜色映射（antd 预设色已做灰度调和，符合纯硬色禁令） */
export const typeColorMap: Record<string, string> = {
  content: 'blue',
  ad: 'orange',
  seo: 'green',
  social: 'purple',
  direct: 'cyan',
};

/** 发布记录状态标签 */
export const PUBLISH_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: '待发布', color: 'default' },
  published: { label: '已发布', color: 'green' },
  failed: { label: '失败', color: 'red' },
  scheduled: { label: '已排期', color: 'orange' },
  cancelled: { label: '已取消', color: 'default' },
};

/** 审核级别标签 */
export const REVIEW_LEVEL_LABELS: Record<string, string> = {
  initial: '初审', review: '复审', final: '终审',
};

/** 审核结果标签 */
export const REVIEW_RESULT_LABELS: Record<string, { label: string; color: string }> = {
  pass: { label: '通过', color: 'green' },
  reject: { label: '驳回', color: 'red' },
  pending: { label: '待审', color: 'orange' },
};
