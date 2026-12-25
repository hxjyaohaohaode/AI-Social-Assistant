/**
 * SidebarFooter —— 侧边栏底部区域
 *
 * 组成：主题切换按钮 + 设置快捷入口
 *
 * 设计依据：任务清单任务2 SidebarFooter 部分 + 界面设计规范 4.2 玻璃质感
 * 注意：用户头像部分由 HeaderBar 已经渲染（避免重复），此处仅保留
 *       主题切换 + 设置快捷入口的紧凑工具区。
 *
 * 折叠态：仅图标垂直排列
 * 展开态：水平排列，带文字提示
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '@/components/Icon';
// @ts-ignore — Umi Max d.ts 未静态导出 useAccess（运行时由 .umi/plugin-access 注入），
// 与 HeaderBar 的 useModel 同类缺陷，沿用 @ts-ignore 模式
import { useAccess } from '@umijs/max';

interface SidebarFooterProps {
  /** 是否折叠态 */
  collapsed: boolean;
}

/** 快捷入口所需权限码（与 menuData.ts /settings/system 的 canAdmin 声明对齐） */
const SETTINGS_ACCESS_KEY = 'canAdmin';

const SidebarFooter: React.FC<SidebarFooterProps> = ({ collapsed }) => {
  const navigate = useNavigate();
  // 2026-08-22：系统配置为管理员入口（/settings/system 路由 access=canAdmin），
  // 无权限时隐藏快捷按钮，避免展示必然 403 的入口
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const access = useAccess() as unknown as Record<string, boolean> | undefined;
  if (!access?.[SETTINGS_ACCESS_KEY]) return null;

  const handleGoSettings = () => navigate('/settings/system');

  return (
    <div className={`sb-footer${collapsed ? ' sb-footer--collapsed' : ''}`}>
      <button
        type="button"
        className="sb-footer__btn"
        onClick={handleGoSettings}
        title="系统设置"
        aria-label="系统设置"
      >
        <Icon name="Settings" size={16} />
        {!collapsed && <span className="sb-footer__btn-label">系统设置</span>}
      </button>
    </div>
  );
};

export default SidebarFooter;
