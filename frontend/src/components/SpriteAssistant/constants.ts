import { marked } from 'marked';
import type { CapabilityItem } from './types';

/** 打字机单字间隔（毫秒） */
export const TYPING_SPEED = 45;

/**
 * 聊天窗尺寸（任务8 自适应）
 * 桌面端默认 360×480，移动端 90vw×60vh
 */
export const CHAT_WIDTH = 360;
export const CHAT_HEIGHT = 480;
export const CHAT_WIDTH_MIN = 320;
export const CHAT_WIDTH_MAX = 420;
export const CHAT_HEIGHT_MIN = 320;

/** 精灵尺寸（黏土球，任务2） */
export const SPRITE_SIZE = 56;
export const SPRITE_MOBILE_SIZE = 52;

/** 精灵与聊天窗间距 */
export const GAP = 12;

/** 拖拽吸附右边距 */
export const SNAP_RIGHT_MARGIN = 12;

/** 发送防抖时长（秒） */
export const COOLDOWN_SECONDS = 3;

/** Markdown 渲染缓存上限 */
export const MARKDOWN_CACHE_MAX = 200;

/** 标点符号：遇到这些字符时打字延迟加倍 */
export const PUNCTUATION_CHARS = '，。！？、；：\n';

/** 失败时的兜底回复文案 */
export const FAILED_MESSAGE = '抱歉，我暂时无法回答这个问题，请尝试换个问法';

/** 网络异常兜底文案（任务18：不暴露技术细节） */
export const NETWORK_ERROR_MESSAGE = '网络连接异常，请稍后重试';

/** 对话已清除提示文案 */
export const CLEARED_MESSAGE = '对话已清除';

/** 错误重试次数上限（任务18） */
export const MAX_RETRY_COUNT = 3;

/** 降级到本地知识库的提示（任务18） */
export const FALLBACK_MESSAGE = '当前服务暂时不可用，已切换到本地知识库模式，能力可能受限';

/** 历史回溯条数上限（任务17） */
export const HISTORY_LIMIT = 10;

/** Markdown 解析器全局配置 */
marked.setOptions({ breaks: true, gfm: true });

/** 检测系统级"减少动态效果"偏好 */
export const readPrefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

/**
 * 能力矩阵（任务10）
 * 4 类 × 4 项 = 16 项能力，每项附触发关键词用于本地意图识别
 */
export const CAPABILITY_MATRIX: CapabilityItem[] = [
  // 查询类
  { id: 'query-data', label: '查数据', category: 'query', keywords: ['数据', '查询', '多少', '统计', '报表', '指标'] },
  { id: 'query-history', label: '查历史', category: 'query', keywords: ['历史', '之前', '上次', '昨天', '过去'] },
  { id: 'query-status', label: '查状态', category: 'query', keywords: ['状态', '在线', '离线', '运行', '是否正常'] },
  { id: 'query-config', label: '查配置', category: 'query', keywords: ['配置', '设置', 'API', '密钥', '参数'] },
  // 创建类
  { id: 'create-copy', label: '创建文案', category: 'create', keywords: ['文案', '写', '创作', '标题', '脚本'] },
  { id: 'create-image', label: '创建图片', category: 'create', keywords: ['图片', '画', '生成图', '海报'] },
  { id: 'create-video', label: '创建视频', category: 'create', keywords: ['视频', '剪辑', '生成视频'] },
  { id: 'create-task', label: '创建任务', category: 'create', keywords: ['任务', '提醒', '日程', '计划'] },
  // 操作类
  { id: 'operate-publish', label: '发布内容', category: 'operate', keywords: ['发布', '推送', '上线', '发表'] },
  { id: 'operate-audit', label: '审核内容', category: 'operate', keywords: ['审核', '审批', '通过', '驳回'] },
  { id: 'operate-assign', label: '分配任务', category: 'operate', keywords: ['分配', '指派', '派发', '安排'] },
  { id: 'operate-config', label: '调整配置', category: 'operate', keywords: ['调整', '修改配置', '更新', '变更'] },
  // 分析类
  { id: 'analyze-data', label: '数据分析', category: 'analyze', keywords: ['分析', '解读', '洞察', '原因'] },
  { id: 'analyze-trend', label: '趋势预测', category: 'analyze', keywords: ['趋势', '预测', '未来', '走势'] },
  { id: 'analyze-competitor', label: '竞品分析', category: 'analyze', keywords: ['竞品', '对手', '对比', '竞争'] },
  { id: 'analyze-effect', label: '效果评估', category: 'analyze', keywords: ['效果', '评估', 'ROI', '转化'] },
];

/** 能力类别标签 */
export const CATEGORY_LABELS: Record<CapabilityItem['category'], string> = {
  query: '查询类',
  create: '创建类',
  operate: '操作类',
  analyze: '分析类',
};

/**
 * 信任等级映射（任务15 / 任务22）
 * 查询类 → full；创建/分析类 → partial；操作类 → always
 *
 * 此为默认配置，用户可在设置页 /settings/trust-config 自定义覆盖。
 * 运行时通过 useTrustConfig 读取 localStorage 中的用户配置。
 */
export const CATEGORY_TRUST: Record<CapabilityItem['category'], 'full' | 'partial' | 'always'> = {
  query: 'full',
  create: 'partial',
  analyze: 'partial',
  operate: 'always',
};

/** 任务22：信任等级默认配置（与 CATEGORY_TRUST 保持一致，作为 useTrustConfig 的兜底值） */
export const DEFAULT_TRUST_CONFIG: Record<CapabilityItem['category'], 'full' | 'partial' | 'always'> = {
  query: 'full',
  create: 'partial',
  analyze: 'partial',
  operate: 'always',
};

/** 任务22：信任等级可选项（用于设置页 Segmented） */
export const TRUST_LEVEL_OPTIONS: { value: 'full' | 'partial' | 'always'; label: string; desc: string }[] = [
  { value: 'full', label: '完全信任', desc: '直接执行，无需确认' },
  { value: 'partial', label: '部分信任', desc: '展示执行计划，确认后执行' },
  { value: 'always', label: '每次确认', desc: '展示完整操作详情，每次确认' },
];

/** 本地存储键 */
export const STORAGE_KEYS = {
  feedback: 'sprite-feedback-count',
  schedules: 'sprite-schedules',
  evolution: 'sprite-evolution',
  trustConfig: 'sprite-trust-config', // 任务22：信任等级配置
  personality: 'sprite-current-personality', // Task 23.2：当前人格偏好持久化
} as const;

/**
 * 任务22：根据能力项生成默认执行 prompt。
 *
 * 设计意图：
 * - 查询类（full trust）直接执行时，需要一个明确的 prompt 触发助手回复
 * - partial/always 确认后执行时，复用同一 prompt 保证行为一致
 * - prompt 以 [能力标签] 前缀，便于后端识别意图
 */
export function buildCapabilityPrompt(capability: CapabilityItem): string {
  switch (capability.id) {
    case 'query-data':
      return '[查数据] 请展示当前关键数据指标摘要';
    case 'query-history':
      return '[查历史] 请展示最近的操作历史记录';
    case 'query-status':
      return '[查状态] 请展示当前系统运行状态';
    case 'query-config':
      return '[查配置] 请展示当前系统配置摘要';
    case 'create-copy':
      return '[创建文案] 请根据当前上下文创作一段文案';
    case 'create-image':
      return '[创建图片] 请根据当前上下文生成一张图片';
    case 'create-video':
      return '[创建视频] 请根据当前上下文生成一段视频';
    case 'create-task':
      return '[创建任务] 请根据当前上下文创建一个任务';
    case 'operate-publish':
      return '[发布内容] 请发布当前待发布的内容';
    case 'operate-audit':
      return '[审核内容] 请审核当前待审核的内容';
    case 'operate-assign':
      return '[分配任务] 请分配当前待分配的任务';
    case 'operate-config':
      return '[调整配置] 请调整当前系统配置';
    case 'analyze-data':
      return '[数据分析] 请分析当前数据并给出洞察';
    case 'analyze-trend':
      return '[趋势预测] 请基于当前数据预测未来趋势';
    case 'analyze-competitor':
      return '[竞品分析] 请分析主要竞品现状';
    case 'analyze-effect':
      return '[效果评估] 请评估近期运营效果与 ROI';
    default:
      return '[' + capability.label + '] 请执行相关操作';
  }
}

/** localStorage 读取容错 */
export function safeReadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** localStorage 写入容错 */
export function safeWriteJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 容量超限或隐私模式，忽略
  }
}

/** MemoryPanel：记忆类型 → 中文标签映射 */
export const MEMORY_TYPE_LABELS: Record<string, string> = {
  preference: '偏好',
  decision: '决策',
  summary: '摘要',
  fact: '技能',
  general: '通用',
};

/** MemoryPanel：记忆类型枚举 */
export type MemoryType = 'preference' | 'decision' | 'summary' | 'fact' | 'general';
