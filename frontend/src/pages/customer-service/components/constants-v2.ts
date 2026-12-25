import type { SessionStatus, SessionPlatform } from '@/types/customer-service-v2';

/**
 * 智能客服 V2 常量与工具函数
 *
 * 设计意图：
 *   1. 集中管理平台标签映射、状态标签映射
 *   2. 提供派生工具函数（显示名、时间格式化等）
 *   3. 与 v1 (constants.ts) 完全独立，避免类型冲突
 *
 * 设计规范合规：
 *   - 第二章：禁止纯硬色，使用灰度调和色
 *   - WCAG AA 级色彩对比度（文字色与背景色对比度 ≥ 4.5:1）
 *
 * 信息时效：截至 2026-07-15
 */

/** 平台标签与图标映射（覆盖主流平台 + 通用 fallback） */
export const platformConfig: Record<string, { label: string; icon: string; color: string }> = {
  douyin: { label: '抖音', icon: 'Video', color: '#1A1A1E' },
  xiaohongshu: { label: '小红书', icon: 'Book', color: '#C73E3E' },
  wechat_channel: { label: '视频号', icon: 'MessageSquare', color: '#3D7A6E' },
  wechat: { label: '微信', icon: 'MessageSquare', color: '#3D7A6E' },
  weibo: { label: '微博', icon: 'Globe', color: '#8B6210' },
  kuaishou: { label: '快手', icon: 'Video', color: '#8B6210' },
};

/** 会话状态配置：颜色 + 中文标签 + 描述 */
export const statusConfig: Record<SessionStatus, { color: string; label: string; description: string }> = {
  active: { color: '#4A6FA5', label: 'AI 自动回复中', description: 'AI 正在处理客户消息' },
  waiting: { color: '#8B6210', label: '等待接管', description: '客户请求人工服务' },
  agent: { color: '#9B6DD1', label: '人工接管中', description: '客服正在处理' },
  closed: { color: '#8E8D89', label: '已关闭', description: '会话已结束' },
};

/** 每页加载的会话数 */
export const SESSION_PAGE_SIZE = 50;

/** 每页加载的消息数 */
export const MESSAGE_PAGE_SIZE = 50;

/** 聊天窗口可见的最大消息数（防止 DOM 性能问题） */
export const MAX_VISIBLE_MESSAGES = 200;

/**
 * 从 Session 派生显示名
 * 优先级：sourceUserName > sourceUserId（短化处理）
 */
export function deriveDisplayName(session: { sourceUserName: string | null; sourceUserId: string }): string {
  if (session.sourceUserName) return session.sourceUserName;
  const uid = session.sourceUserId;
  return uid.length <= 8 ? uid : `用户${uid.slice(-6)}`;
}

/**
 * 格式化会话最后消息时间（智能展示：今天显示 HH:mm，昨天显示"昨天"，更早显示 MM-DD）
 */
export function formatLastMessageTime(time: string | null): string {
  if (!time) return '';
  const msgDate = new Date(time);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const msgDay = new Date(msgDate.getFullYear(), msgDate.getMonth(), msgDate.getDate());

  if (msgDay.getTime() === today.getTime()) {
    return msgDate.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  if (msgDay.getTime() === yesterday.getTime()) {
    return '昨天';
  }
  return msgDate.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

/**
 * 获取平台显示配置（带 fallback）
 */
export function getPlatformConfig(platform: SessionPlatform): { label: string; icon: string; color: string } {
  return platformConfig[platform] ?? { label: platform || '未知平台', icon: 'MessageSquare', color: '#8E8D89' };
}
