/**
 * useFilteredMenu —— 基于权限码过滤侧边栏菜单（2026-08-22 新增）
 *
 * 设计意图：
 *   - menuData.ts 中每个菜单项新增 access 字段（权限码，与 src/access.ts 导出的
 *     access key 对齐：canAnalyze / canEdit / canOperate / canAdmin / canLogin），
 *     并与 .umirc.ts 路由表 access 声明保持一致（路由守卫为强制层，菜单过滤为展示层）
 *   - 本 hook 用 Umi access 插件的 useAccess() 读取当前用户权限映射，
 *     过滤掉无权访问的菜单项；分组内全部子项被过滤时整组隐藏
 *   - useAccess 与 HeaderBar 的 useModel 同属 "@umijs/max d.ts 未静态导出" 的
 *     类型缺陷（运行时由 .umi/plugin-access 注入），沿用 @ts-ignore + 类型断言模式
 */
import { useMemo } from 'react';
// @ts-ignore — Umi Max d.ts 未静态导出 useAccess（见文件顶部注释），运行时由 Umi 插件注入
import { useAccess } from '@umijs/max';
import { sidebarMenuGroups } from '../menuData';
import type { SidebarGroupData, SidebarSubItem } from '../types';

/** 权限映射表：access key → 是否拥有 */
type AccessMap = Record<string, boolean>;

/** 单项可见性：未声明 access 视为公开；声明了则以 access 映射为准 */
function isItemVisible(item: SidebarSubItem, access: AccessMap | null): boolean {
  if (!item.access) return true;
  if (!access) return true;
  return Boolean(access[item.access]);
}

/**
 * 纯函数过滤（便于单测与命令面板/移动端复用）：
 * 过滤无权子项，子项清空的分组整体移除
 */
export function filterMenuByAccess(
  groups: readonly SidebarGroupData[],
  access: AccessMap | null,
): SidebarGroupData[] {
  const result: SidebarGroupData[] = [];
  for (const group of groups) {
    const items = group.items.filter((item) => isItemVisible(item, access));
    if (items.length === 0) continue;
    result.push({ ...group, items });
  }
  return result;
}

/** Hook：当前用户可见的菜单分组 */
export function useFilteredMenuGroups(): SidebarGroupData[] {
  const access = useAccess() as unknown as AccessMap | undefined;
  return useMemo(() => filterMenuByAccess(sidebarMenuGroups, access ?? null), [access]);
}
