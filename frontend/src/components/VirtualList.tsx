/**
 * VirtualList —— 虚拟滚动列表组件（任务4.2）
 *
 * 设计意图（依据《界面设计规范.md》第六章 动效与微交互）：
 *   1. 仅渲染可视区域内的列表项 + 缓冲区，支持万级数据
 *   2. 支持动态高度（通过 ResizeObserver 测量）
 *   3. 平滑滚动，60fps 性能
 *   4. 滚动条样式与原生一致，无突变
 *
 * 实现方式：
 *   - 不依赖 react-window（避免新增依赖），自实现简化版
 *   - 固定高度：用纯算法计算可视窗口
 *   - 动态高度：先用预估高度渲染，挂载后通过 ResizeObserver 测量并修正
 *
 * 使用方式：
 *   <VirtualList
 *     items={items}
 *     itemHeight={60}        // 固定高度
 *     height={600}            // 容器高度
 *     renderItem={({ item, index }) => <div>{item.name}</div>}
 *   />
 *
 * 信息时效：截至 2026-07-19
 * 依据：MDN — https://developer.mozilla.org/en-US/docs/Web/API/Resize_Observer_API
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface VirtualListItem<T> {
  /** 数据项 */
  item: T;
  /** 在原数组中的索引 */
  index: number;
}

export interface VirtualListProps<T> {
  /** 数据数组 */
  items: T[];
  /** 渲染单项的函数 */
  renderItem: (props: VirtualListItem<T>) => React.ReactNode;
  /** 容器高度（px） */
  height: number;
  /** 单项高度（px）— 固定高度模式必填 */
  itemHeight?: number;
  /** 预估单项高度（动态高度模式使用，默认 60） */
  estimatedItemHeight?: number;
  /** 是否启用动态高度测量（默认 false） */
  dynamicHeight?: boolean;
  /** 上下缓冲区项数（默认 5） */
  overscan?: number;
  /** 容器 className */
  className?: string;
  /** 容器 style */
  style?: React.CSSProperties;
  /** 滚动到顶部回调 */
  onScrollTop?: () => void;
  /** 滚动到底部回调（用于无限加载） */
  onScrollBottom?: () => void;
  /** 滚动回调（用于同步外部状态） */
  onScroll?: (scrollTop: number) => void;
  /** 获取项 key（用于 React diff） */
  getKey?: (item: T, index: number) => string | number;
}

/** 缓冲区比例（相对可视项数） */
const OVERSCAN_DEFAULT = 5;

function VirtualList<T>(props: VirtualListProps<T>): JSX.Element {
  const {
    items,
    renderItem,
    height,
    itemHeight,
    estimatedItemHeight = 60,
    dynamicHeight = false,
    overscan = OVERSCAN_DEFAULT,
    className,
    style,
    onScrollTop,
    onScrollBottom,
    onScroll,
    getKey,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [scrollTop, setScrollTop] = useState<number>(0);
  const [measuredHeights, setMeasuredHeights] = useState<Map<number, number>>(new Map());

  /** 单项高度（动态模式优先用 measuredHeights，否则用 itemHeight / estimatedItemHeight） */
  const getItemHeight = useCallback(
    (index: number): number => {
      if (dynamicHeight) {
        return measuredHeights.get(index) ?? estimatedItemHeight;
      }
      return itemHeight ?? estimatedItemHeight;
    },
    [dynamicHeight, measuredHeights, itemHeight, estimatedItemHeight],
  );

  /** 总高度 */
  const totalHeight = useMemo(() => {
    if (items.length === 0) return 0;
    return items.reduce((sum, _, idx) => sum + getItemHeight(idx), 0);
  }, [items, getItemHeight]);

  /** 计算每项的累计 offset（top 位置） */
  const offsets = useMemo(() => {
    const result: number[] = new Array(items.length + 1);
    result[0] = 0;
    for (let i = 0; i < items.length; i++) {
      result[i + 1] = result[i] + getItemHeight(i);
    }
    return result;
  }, [items, getItemHeight]);

  /** 计算可视范围 [startIndex, endIndex] */
  const visibleRange = useMemo(() => {
    if (items.length === 0) return { startIndex: 0, endIndex: 0 };

    // 二分查找 startIndex（第一个 bottom > scrollTop 的项）
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid + 1] <= scrollTop) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    const startIndex = Math.max(0, lo - overscan);

    // 二分查找 endIndex（第一个 top > scrollTop + height 的项）
    const viewportBottom = scrollTop + height;
    let lo2 = startIndex;
    let hi2 = items.length;
    while (lo2 < hi2) {
      const mid = (lo2 + hi2) >> 1;
      if (offsets[mid] < viewportBottom) {
        lo2 = mid + 1;
      } else {
        hi2 = mid;
      }
    }
    const endIndex = Math.min(items.length, lo2 + overscan);

    return { startIndex, endIndex };
  }, [items, offsets, scrollTop, height, overscan]);

  /** 可视项数组 */
  const visibleItems = useMemo(() => {
    const result: Array<{ item: T; index: number; top: number; height: number }> = [];
    for (let i = visibleRange.startIndex; i < visibleRange.endIndex; i++) {
      result.push({
        item: items[i],
        index: i,
        top: offsets[i],
        height: getItemHeight(i),
      });
    }
    return result;
  }, [items, visibleRange, offsets, getItemHeight]);

  /** 滚动事件处理（rAF 节流） */
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const target = e.currentTarget;
      const newScrollTop = target.scrollTop;
      // 使用 rAF 节流，避免每次滚动都触发 setState
      window.requestAnimationFrame(() => {
        setScrollTop(newScrollTop);
        onScroll?.(newScrollTop);
        // 滚动到顶部 / 底部触发回调
        if (newScrollTop <= 0) {
          onScrollTop?.();
        }
        if (newScrollTop + target.clientHeight >= target.scrollHeight - 1) {
          onScrollBottom?.();
        }
      });
    },
    [onScroll, onScrollTop, onScrollBottom],
  );

  /** 动态高度测量：通过 ResizeObserver 监听可见项的高度变化 */
  useEffect(() => {
    if (!dynamicHeight) return;
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      setMeasuredHeights((prev) => {
        const next = new Map(prev);
        let changed = false;
        for (const entry of entries) {
          const el = entry.target as HTMLDivElement;
          const idxAttr = el.dataset.virtualIndex;
          if (idxAttr === undefined) continue;
          const idx = parseInt(idxAttr, 10);
          const newHeight = Math.round(entry.contentRect.height);
          if (prev.get(idx) !== newHeight) {
            next.set(idx, newHeight);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });

    itemRefs.current.forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
    };
  }, [dynamicHeight, visibleRange.startIndex, visibleRange.endIndex]);

  /** 缓存 item ref */
  const setItemRef = useCallback(
    (index: number) => (el: HTMLDivElement | null) => {
      if (el) {
        itemRefs.current.set(index, el);
      } else {
        itemRefs.current.delete(index);
      }
    },
    [],
  );

  return (
    <div
      ref={containerRef}
      className={className}
      onScroll={handleScroll}
      style={{
        height,
        overflowY: 'auto',
        position: 'relative',
        // 平滑滚动，但禁用 overscroll-behavior 避免触底反弹
        scrollBehavior: 'auto',
        overscrollBehavior: 'contain',
        WebkitOverflowScrolling: 'touch',
        ...style,
      }}
      role="list"
      aria-rowcount={items.length}
    >
      {/* 总高度占位容器 */}
      <div
        style={{
          height: totalHeight,
          position: 'relative',
          width: '100%',
        }}
        aria-hidden="true"
      >
        {/* 可视项渲染 */}
        {visibleItems.map(({ item, index, top, height: itemH }) => {
          const key = getKey ? getKey(item, index) : index;
          return (
            <div
              key={key}
              ref={setItemRef(index)}
              data-virtual-index={index}
              style={{
                position: 'absolute',
                top,
                left: 0,
                width: '100%',
                height: dynamicHeight ? 'auto' : itemH,
                // 防止内容溢出影响其他项测量
                overflow: 'hidden',
              }}
              role="listitem"
              aria-rowindex={index + 1}
            >
              {renderItem({ item, index })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default VirtualList;
