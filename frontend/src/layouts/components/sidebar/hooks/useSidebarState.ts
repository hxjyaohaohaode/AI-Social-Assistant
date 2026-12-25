/**
 * useSidebarState —— 侧边栏状态管理 Hook
 *
 * 集中管理：
 * 1. 折叠/展开状态（localStorage 持久化）
 * 2. 展开态宽度（拖拽 Rail 调整，localStorage 持久化）
 * 3. 一级手风琴当前展开分组（仅一组展开，激活路由所属组自动展开）
 * 4. 二级子菜单折叠集合（独立折叠，可同时展开多个分组下的子菜单）
 * 5. 最近访问路由（最多 5 条，命令面板展示）
 * 6. 收藏菜单集合（用户点击星标切换）
 *
 * 设计意图：所有可持久化状态通过 localStorage 记忆，
 * 首次访问默认折叠 + 默认宽度 240px（符合任务清单任务6）。
 *
 * 严格类型：无 any，所有 setState 输入显式标注。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { STORAGE_KEYS, SIDEBAR_DIMENSIONS, MAX_RECENTS } from '../menuData';

/** localStorage 安全读取 */
const readStored = <T,>(key: string, fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

/** localStorage 安全写入 */
const writeStored = (key: string, value: unknown): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 静默失败 — 私密模式或配额超限不应阻塞 UI
  }
};

/** 限制宽度在合法区间 [minWidth, maxWidth] */
const clampWidth = (w: number): number => {
  return Math.min(
    Math.max(w, SIDEBAR_DIMENSIONS.minWidth),
    SIDEBAR_DIMENSIONS.maxWidth,
  );
};

export interface SidebarStateApi {
  /** 是否折叠态 */
  collapsed: boolean;
  /** 切换折叠/展开 */
  toggleCollapsed: () => void;
  /** 直接设置折叠态 */
  setCollapsed: (v: boolean) => void;

  /** 展开态宽度（px） */
  width: number;
  /** 设置展开态宽度（自动 clamp） */
  setWidth: (w: number) => void;
  /** 拖拽过程中临时宽度（不持久化），null 表示非拖拽中 */
  draggingWidth: number | null;
  /** 拖拽开始 */
  beginDrag: () => void;
  /** 拖拽中更新宽度（仅内存） */
  updateDragWidth: (w: number) => void;
  /** 拖拽结束（持久化） */
  endDrag: () => void;

  /** 一级手风琴当前展开的分组 key（null 表示全部折叠） */
  expandedGroupKey: string | null;
  /** 切换一级分组展开状态（手风琴行为：展开新组则关闭旧组） */
  toggleGroup: (key: string) => void;
  /** 设置激活的分组（自动展开，不强制关闭其他组） */
  activateGroup: (key: string) => void;

  /** 二级子菜单折叠集合（按 group.key 标记，true=折叠） */
  collapsedSubKeys: Record<string, boolean>;
  /** 切换二级子菜单折叠 */
  toggleSub: (groupKey: string) => void;

  /** 最近访问路径（最多 5 条，新的在前） */
  recents: string[];
  /** 记录一次访问 */
  pushRecent: (path: string) => void;

  /** 收藏路径集合 */
  favorites: string[];
  /** 切换收藏 */
  toggleFavorite: (path: string) => void;
  /** 判断是否已收藏 */
  isFavorite: (path: string) => boolean;
}

/**
 * 侧边栏状态 Hook
 * @param activeGroupKey 当前路由所属的分组 key（用于自动展开）
 */
export const useSidebarState = (activeGroupKey: string | null): SidebarStateApi => {
  // ── 折叠态 ──
  const [collapsed, setCollapsedState] = useState<boolean>(() => {
    const stored = readStored<boolean | null>(STORAGE_KEYS.collapsed, null);
    // 默认折叠（true），仅当显式存储 false 时才展开
    return stored !== false;
  });
  useEffect(() => {
    writeStored(STORAGE_KEYS.collapsed, collapsed);
  }, [collapsed]);

  const setCollapsed = useCallback((v: boolean) => setCollapsedState(v), []);
  const toggleCollapsed = useCallback(
    () => setCollapsedState((prev) => !prev),
    [],
  );

  // ── 展开宽度 ──
  const [width, setWidthState] = useState<number>(() => {
    const stored = readStored<number | null>(STORAGE_KEYS.width, null);
    if (typeof stored === 'number' && Number.isFinite(stored)) {
      return clampWidth(stored);
    }
    return SIDEBAR_DIMENSIONS.expandedWidth;
  });
  const [draggingWidth, setDraggingWidth] = useState<number | null>(null);

  const setWidth = useCallback((w: number) => {
    const clamped = clampWidth(w);
    setWidthState(clamped);
    writeStored(STORAGE_KEYS.width, clamped);
  }, []);

  const beginDrag = useCallback(() => setDraggingWidth((w) => w ?? width), [width]);
  const updateDragWidth = useCallback((w: number) => {
    setDraggingWidth(clampWidth(w));
  }, []);
  const endDrag = useCallback(() => {
    setWidthState((prev) => {
      const finalWidth = draggingWidth ?? prev;
      const clamped = clampWidth(finalWidth);
      writeStored(STORAGE_KEYS.width, clamped);
      return clamped;
    });
    setDraggingWidth(null);
  }, [draggingWidth]);

  // ── 一级手风琴 ──
  // 激活路由变化时自动展开对应分组（不影响用户已展开的其他分组）
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(
    activeGroupKey,
  );
  useEffect(() => {
    if (activeGroupKey) {
      setExpandedGroupKey(activeGroupKey);
    }
  }, [activeGroupKey]);

  const toggleGroup = useCallback((key: string) => {
    setExpandedGroupKey((prev) => (prev === key ? null : key));
  }, []);
  const activateGroup = useCallback((key: string) => {
    setExpandedGroupKey(key);
  }, []);

  // ── 二级子菜单折叠 ──
  const [collapsedSubKeys, setCollapsedSubKeys] = useState<Record<string, boolean>>({});
  const toggleSub = useCallback((groupKey: string) => {
    setCollapsedSubKeys((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  }, []);

  // ── 最近访问 ──
  const [recents, setRecents] = useState<string[]>(() =>
    readStored<string[]>(STORAGE_KEYS.recents, []),
  );
  useEffect(() => {
    writeStored(STORAGE_KEYS.recents, recents);
  }, [recents]);
  const pushRecent = useCallback((path: string) => {
    if (!path || path === '/login') return;
    setRecents((prev) => {
      const filtered = prev.filter((p) => p !== path);
      return [path, ...filtered].slice(0, MAX_RECENTS);
    });
  }, []);

  // ── 收藏 ──
  const [favorites, setFavorites] = useState<string[]>(() =>
    readStored<string[]>(STORAGE_KEYS.favorites, []),
  );
  useEffect(() => {
    writeStored(STORAGE_KEYS.favorites, favorites);
  }, [favorites]);
  const toggleFavorite = useCallback((path: string) => {
    setFavorites((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path],
    );
  }, []);
  const isFavorite = useCallback(
    (path: string) => favorites.includes(path),
    [favorites],
  );

  return useMemo<SidebarStateApi>(
    () => ({
      collapsed,
      setCollapsed,
      toggleCollapsed,
      width,
      setWidth,
      draggingWidth,
      beginDrag,
      updateDragWidth,
      endDrag,
      expandedGroupKey,
      toggleGroup,
      activateGroup,
      collapsedSubKeys,
      toggleSub,
      recents,
      pushRecent,
      favorites,
      toggleFavorite,
      isFavorite,
    }),
    [
      collapsed,
      setCollapsed,
      toggleCollapsed,
      width,
      setWidth,
      draggingWidth,
      beginDrag,
      updateDragWidth,
      endDrag,
      expandedGroupKey,
      toggleGroup,
      activateGroup,
      collapsedSubKeys,
      toggleSub,
      recents,
      pushRecent,
      favorites,
      toggleFavorite,
      isFavorite,
    ],
  );
};
