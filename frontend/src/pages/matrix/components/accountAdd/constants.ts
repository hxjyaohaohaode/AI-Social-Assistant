import type { Platform } from '@/types/account';

/**
 * 账号添加模态框相关常量与类型定义。
 *
 * 从 AccountAddModal.tsx 提取，使主文件 ≤300 行（设计规范要求）。
 * 仅包含纯数据/类型声明，不含 JSX 与运行时逻辑。
 */

/** 账号添加模态框属性 */
export interface AccountAddModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

/** OAuth 授权流程步骤状态：0=未发起 / 1=发起中 / 2=等待扫码 / 3=绑定完成 */
export type OAuthStep = 0 | 1 | 2 | 3;

/** 平台中文标签映射 */
export const platformLabels: Record<Platform, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

/** 平台选项（用于 Select 组件，保持与 platformLabels 一致） */
export const platformOptions: { value: Platform; label: string }[] = [
  { value: 'douyin', label: '抖音' },
  { value: 'xiaohongshu', label: '小红书' },
  { value: 'wechat_channel', label: '视频号' },
];

/**
 * 各平台绑定引导文案。
 * - 抖音：官方 OAuth，需先在系统设置配置 Client Key/Secret
 * - 小红书 / 视频号：暂未开放 OAuth API，走 Cookie 绑定降级路径
 */
export const platformGuides: Record<Platform, string> = {
  douyin:
    '使用抖音App扫描授权二维码，授权后系统将自动获取您的抖音账号数据。首次使用前，请先在「系统设置 → 平台集成」中配置抖音应用的 Client Key 和 Client Secret。',
  xiaohongshu:
    '小红书暂未开放OAuth API，请使用浏览器登录小红书创作者中心，复制Cookie数据粘贴到下方完成绑定。Cookie绑定后系统将记录账号授权状态，但平台数据（粉丝数等）需手动编辑。',
  wechat_channel:
    '视频号暂未开放API接口，请使用浏览器登录视频号助手，复制Cookie数据粘贴到下方完成绑定。Cookie绑定后系统将记录账号授权状态，但平台数据（粉丝数等）需手动编辑。',
};
