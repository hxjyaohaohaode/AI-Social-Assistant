import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { gsap } from 'gsap';
import type { CSSProperties } from 'react';
import './Masonry.less';

/**
 * Masonry —— gsap FLIP 瀑布流（bits 版）
 *
 * 与现有 MasonryGrid 的差异（能力不等价点，本组件为其增强版）：
 * 1. 图片预加载增加并发上限（每批 12 张）与整体 4s 超时放行——
 *    慢图/坏图不再无限阻塞入场动画。
 * 2. 动画 effect 增加 gsap killTweensOf 清理，杜绝卸载/重排后的僵尸 tween。
 * 3. matchMedia / ResizeObserver 均做存在性防御（SSR / jsdom 等无 DOM 能力环境）。
 *
 * 设计要点：
 * - 响应式列数：≥1500px 5 列 / ≥1000px 4 列 / ≥600px 3 列 / ≥400px 2 列 / 其余 1 列。
 * - 首次入场：fromTo（方向 animateFrom + blurToFocus 模糊聚焦）；此后重排：to + overwrite。
 * - prefers-reduced-motion：gsap.set 直出目标态，无位移动画。
 */

export interface MasonryItem {
  /** 唯一标识 */
  id: string;
  /** 图片 URL */
  img: string;
  /** 点击跳转 URL（可选，onItemClick 优先） */
  url?: string;
  /** 原始高度（参与瀑布流列高计算） */
  height: number;
}

export interface MasonryProps {
  /** 瀑布流数据项 */
  items: MasonryItem[];
  /** GSAP 缓动函数，默认 'power3.out' */
  ease?: string;
  /** 重排过渡时长（秒），默认 0.6 */
  duration?: number;
  /** 首次入场逐项延迟（秒），默认 0.05 */
  stagger?: number;
  /** 首次入场方向 */
  animateFrom?: 'top' | 'bottom' | 'left' | 'right' | 'center' | 'random';
  /** 悬停时是否缩放，默认 true */
  scaleOnHover?: boolean;
  /** 悬停缩放比例，默认 0.95 */
  hoverScale?: number;
  /** 首次入场是否从模糊到清晰，默认 true */
  blurToFocus?: boolean;
  /** 悬停时是否显示色彩叠加，默认 false */
  colorShiftOnHover?: boolean;
  /** 点击回调（提供后覆盖 url 跳转） */
  onItemClick?: (item: MasonryItem) => void;
  /** 附加类名 */
  className?: string;
}

/** 预加载并发上限 */
const PRELOAD_CONCURRENCY = 12;
/** 预加载整体超时（毫秒），超时后放行入场动画不再等待 */
const PRELOAD_TIMEOUT_MS = 4000;

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 响应式断点匹配（matchMedia 存在性防御） */
function useMedia(queries: string[], values: number[], defaultValue: number): number {
  const get = (): number => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return defaultValue;
    }
    const index = queries.findIndex((q) => window.matchMedia(q).matches);
    return values[index] ?? defaultValue;
  };

  const [value, setValue] = useState<number>(get);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const handler = (): void => setValue(get());
    queries.forEach((q) => window.matchMedia(q).addEventListener('change', handler));
    return () =>
      queries.forEach((q) => window.matchMedia(q).removeEventListener('change', handler));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queries]);

  return value;
}

interface MeasureState {
  width: number;
  height: number;
}

/** 容器尺寸测量（ResizeObserver 存在性防御：无 RO 时降级一次性 offset 读取） */
// 返回类型注解从宽：兼容 @types/react 新旧两版 RefObject 泛型定义（结构等价，运行时无差异）
function useMeasure(): [React.RefObject<HTMLDivElement>, MeasureState] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<MeasureState>({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof ResizeObserver === 'undefined') {
      setSize({ width: el.offsetWidth, height: el.offsetHeight });
      return;
    }
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        const { width, height } = entry.contentRect;
        setSize({ width, height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return [ref, size];
}

const loadImage = (src: string): Promise<void> =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });

/**
 * 并发受限预加载：批内并行（≤12）、批间串行；
 * 整体 4s 超时后放行（未完成的加载在后台继续，不阻塞入场动画）。
 */
const preloadImages = async (urls: string[]): Promise<void> => {
  const loadAll = (async (): Promise<void> => {
    for (let i = 0; i < urls.length; i += PRELOAD_CONCURRENCY) {
      await Promise.all(urls.slice(i, i + PRELOAD_CONCURRENCY).map(loadImage));
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PRELOAD_TIMEOUT_MS);
  });
  try {
    await Promise.race([loadAll, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

interface GridItem extends MasonryItem {
  x: number;
  y: number;
  w: number;
  h: number;
}

const Masonry = ({
  items,
  ease = 'power3.out',
  duration = 0.6,
  stagger = 0.05,
  animateFrom = 'bottom',
  scaleOnHover = true,
  hoverScale = 0.95,
  blurToFocus = true,
  colorShiftOnHover = false,
  onItemClick,
  className = '',
}: MasonryProps) => {
  const columns = useMedia(
    ['(min-width:1500px)', '(min-width:1000px)', '(min-width:600px)', '(min-width:400px)'],
    [5, 4, 3, 2],
    1,
  );

  const [containerRef, { width }] = useMeasure();
  const [imagesReady, setImagesReady] = useState<boolean>(false);

  // 预加载：并发 12 上限 + 4s 超时放行；卸载后不再 setState
  useEffect(() => {
    let cancelled = false;
    preloadImages(items.map((i) => i.img)).then(() => {
      if (!cancelled) setImagesReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [items]);

  const grid = useMemo<GridItem[]>(() => {
    // 预加载未放行前不渲染网格项：避免无动画裸闪（超时 4s 兜底放行）
    if (!width || !imagesReady) return [];
    const colHeights = new Array<number>(columns).fill(0);
    const columnWidth = width / columns;
    return items.map((child) => {
      const col = colHeights.indexOf(Math.min(...colHeights));
      const x = columnWidth * col;
      const height = child.height / 2;
      const y = colHeights[col];
      colHeights[col] += height;
      return { ...child, x, y, w: columnWidth, h: height };
    });
  }, [columns, items, width, imagesReady]);

  const hasMounted = useRef<boolean>(false);
  const containerRectRef = useRef<DOMRect | null>(null);

  const getInitialPosition = (item: GridItem): { x: number; y: number } => {
    const containerRect = containerRectRef.current;
    if (!containerRect) return { x: item.x, y: item.y };

    let direction = animateFrom;
    if (direction === 'random') {
      const directions: Array<'top' | 'bottom' | 'left' | 'right'> = [
        'top',
        'bottom',
        'left',
        'right',
      ];
      direction = directions[Math.floor(Math.random() * directions.length)];
    }

    switch (direction) {
      case 'top':
        return { x: item.x, y: -200 };
      case 'bottom':
        return { x: item.x, y: window.innerHeight + 200 };
      case 'left':
        return { x: -200, y: item.y };
      case 'right':
        return { x: window.innerWidth + 200, y: item.y };
      case 'center':
        return {
          x: containerRect.width / 2 - item.w / 2,
          y: containerRect.height / 2 - item.h / 2,
        };
      default:
        return { x: item.x, y: item.y + 100 };
    }
  };

  useLayoutEffect(() => {
    if (!imagesReady || !containerRef.current) return;
    containerRectRef.current = containerRef.current.getBoundingClientRect();

    const reduced = prefersReducedMotion();

    grid.forEach((item, index) => {
      const selector = `[data-key="${item.id}"]`;
      const animationProps = { x: item.x, y: item.y, width: item.w, height: item.h };

      if (!hasMounted.current) {
        if (reduced) {
          // reduce-motion：直出目标态，无位移动画
          gsap.set(selector, { opacity: 1, ...animationProps });
        } else {
          const initialPos = getInitialPosition(item);
          gsap.fromTo(
            selector,
            {
              opacity: 0,
              x: initialPos.x,
              y: initialPos.y,
              width: item.w,
              height: item.h,
              ...(blurToFocus && { filter: 'blur(10px)' }),
            },
            {
              opacity: 1,
              ...animationProps,
              ...(blurToFocus && { filter: 'blur(0px)' }),
              duration: 0.8,
              ease: 'power3.out',
              delay: index * stagger,
            },
          );
        }
      } else {
        gsap.to(selector, {
          ...animationProps,
          duration: reduced ? 0 : duration,
          ease,
          overwrite: 'auto',
        });
      }
    });

    hasMounted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, imagesReady, stagger, animateFrom, blurToFocus, duration, ease]);

  // 清理：卸载 / 重排前 kill 掉进行中的 tween，避免僵尸动画
  useEffect(
    () => () => {
      grid.forEach((item) => gsap.killTweensOf(`[data-key="${item.id}"]`));
    },
    [grid],
  );

  const handleMouseEnter = (item: MasonryItem): void => {
    if (prefersReducedMotion()) return;
    const selector = `[data-key="${item.id}"]`;
    if (scaleOnHover) {
      gsap.to(selector, { scale: hoverScale, duration: 0.3, ease: 'power2.out' });
    }
  };

  const handleMouseLeave = (item: MasonryItem): void => {
    if (prefersReducedMotion()) return;
    const selector = `[data-key="${item.id}"]`;
    if (scaleOnHover) {
      gsap.to(selector, { scale: 1, duration: 0.3, ease: 'power2.out' });
    }
  };

  const handleClick = (item: GridItem): void => {
    // 回调契约收敛：剥离布局字段（x/y/w/h），对外只暴露 MasonryItem 形状
    const source = items.find((i) => i.id === item.id);
    if (onItemClick && source) {
      onItemClick(source);
    } else if (item.url) {
      window.open(item.url, '_blank', 'noopener');
    }
  };

  const itemStyle = (item: GridItem): CSSProperties => ({
    transform: `translate(${item.x}px, ${item.y}px)`,
    width: item.w,
    height: item.h,
  });

  return (
    <div ref={containerRef} className={`bits-masonry ${className}`}>
      {grid.map((item) => (
        <div
          key={item.id}
          data-key={item.id}
          className="bits-masonry__item"
          style={itemStyle(item)}
          onClick={() => handleClick(item)}
          onMouseEnter={() => handleMouseEnter(item)}
          onMouseLeave={() => handleMouseLeave(item)}
        >
          <div
            className="bits-masonry__img"
            style={{ backgroundImage: `url(${item.img})` }}
          >
            {colorShiftOnHover && <div className="bits-masonry__overlay" />}
          </div>
        </div>
      ))}
    </div>
  );
};

export { Masonry };
export default Masonry;
