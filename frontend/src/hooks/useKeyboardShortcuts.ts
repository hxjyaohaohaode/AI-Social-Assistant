/**
 * useKeyboardShortcuts —— 全局快捷键体系 Hook
 *
 * 设计依据（任务4.3）：
 *   - Ctrl/Cmd + K：命令面板
 *   - Ctrl/Cmd + B：折叠/展开侧边栏
 *   - Ctrl/Cmd + N：新建内容
 *   - Ctrl/Cmd + /：显示快捷键帮助
 *   - Esc：关闭弹窗（由各弹窗自处理，本 Hook 仅触发 onCloseModal 回调）
 *   - 1-9：快速跳转主菜单（1看板/2选题/3内容/4素材库/5采集/6矩阵/7客户/8设置）
 *
 * 设计规范合规（依据《界面设计规范.md》第6章 动效与微交互）：
 *   - 6.3 微交互细节规范：100ms 内响应
 *   - 6.5 无障碍动效：避免在 input/textarea 内触发数字快捷键
 *   - 9.3 可访问性：键盘可达
 *
 * 实现要点：
 *   1. 单一 keydown 监听器，依据 e.key 与 e.metaKey/e.ctrlKey 派发动作
 *   2. 在 input/textarea/contenteditable 中只允许带 Ctrl/Cmd 的组合键触发
 *   3. 通过回调注入动作，与 UI 解耦（layouts/index.tsx 集成时传入具体行为）
 *
 * 信息时效：截至 2026-07-19
 */
import { useEffect, useCallback } from 'react';

/** 数字键到主菜单路径的映射（依据 menuData.ts） */
export const NUM_KEY_ROUTES: ReadonlyArray<{ key: string; path: string; label: string }> = [
  { key: '1', path: '/dashboard', label: '数据看板' },
  { key: '2', path: '/topic-planner', label: '选题规划' },
  { key: '3', path: '/content/list', label: '内容列表' },
  { key: '4', path: '/smart-assets/market', label: '智能素材库' },
  { key: '5', path: '/collection/search', label: '数据采集' },
  { key: '6', path: '/matrix/accounts', label: '账号矩阵' },
  { key: '7', path: '/customer', label: '客户中心' },
  { key: '8', path: '/settings', label: '系统设置' },
];

/** Hook 选项：所有动作通过回调注入，便于 UI 集成 */
export interface UseKeyboardShortcutsOptions {
  /** 打开命令面板（Ctrl+K） */
  onOpenCommandPalette: () => void;
  /** 折叠/展开侧边栏（Ctrl+B） */
  onToggleSidebar: () => void;
  /** 新建内容（Ctrl+N） */
  onCreateContent: () => void;
  /** 显示快捷键帮助（Ctrl+/） */
  onShowShortcutHelp: () => void;
  /** Esc 关闭当前弹窗 */
  onCloseModal?: () => void;
  /** 路由跳转（1-9 数字键） */
  onNavigate?: (path: string) => void;
  /** 是否启用（默认 true，移动端可禁用） */
  enabled?: boolean;
}

/** 判断当前焦点是否在可编辑元素中 */
const isEditingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  // Ant Design 的类名兼容（如 .ant-input 等）
  if (target.closest('.ant-input, .ant-select, .ant-picker')) return true;
  return false;
};

export const useKeyboardShortcuts = (options: UseKeyboardShortcutsOptions): void => {
  const {
    onOpenCommandPalette,
    onToggleSidebar,
    onCreateContent,
    onShowShortcutHelp,
    onCloseModal,
    onNavigate,
    enabled = true,
  } = options;

  const handler = useCallback(
    (e: KeyboardEvent) => {
      if (!enabled) return;

      const isMod = e.metaKey || e.ctrlKey;
      const editing = isEditingTarget(e.target);

      // ─── 组合键（Ctrl/Cmd + X） ───
      if (isMod) {
        // Ctrl/Cmd + K：命令面板
        if (e.key === 'k' || e.key === 'K') {
          e.preventDefault();
          onOpenCommandPalette();
          return;
        }
        // Ctrl/Cmd + B：折叠侧边栏
        if (e.key === 'b' || e.key === 'B') {
          e.preventDefault();
          onToggleSidebar();
          return;
        }
        // Ctrl/Cmd + N：新建内容
        if (e.key === 'n' || e.key === 'N') {
          e.preventDefault();
          onCreateContent();
          return;
        }
        // Ctrl/Cmd + /：显示快捷键帮助
        if (e.key === '/') {
          e.preventDefault();
          onShowShortcutHelp();
          return;
        }
        // 其他 Ctrl/Cmd 组合键不拦截
        return;
      }

      // ─── Esc：关闭弹窗 ───
      if (e.key === 'Escape') {
        if (onCloseModal) {
          onCloseModal();
        }
        return;
      }

      // ─── 数字键 1-8：快速跳转主菜单（编辑态下不触发） ───
      if (!editing && onNavigate) {
        const match = NUM_KEY_ROUTES.find((item) => item.key === e.key);
        if (match) {
          e.preventDefault();
          onNavigate(match.path);
        }
      }
    },
    [
      enabled,
      onOpenCommandPalette,
      onToggleSidebar,
      onCreateContent,
      onShowShortcutHelp,
      onCloseModal,
      onNavigate,
    ],
  );

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
    };
  }, [enabled, handler]);
};

export default useKeyboardShortcuts;
