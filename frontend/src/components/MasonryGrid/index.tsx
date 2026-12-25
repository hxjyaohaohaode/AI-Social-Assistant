import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { gsap } from 'gsap';
import './index.css';

export interface MasonryItem {
  /** 唯一标识 */
  id: string;
  /** 图片 URL */
  img: string;
  /** 点击跳转 URL（可选） */
  url?: string;
  /** 原始高度（用于计算瀑布流比例） */
  height: number;
  /** 自定义渲染内容（覆盖默认图片展示） */
  render?: (item: MasonryItem) => React.ReactNode;
}

export interface MasonryGridProps {
  /** 瀑布流数据项 */
  items: MasonryItem[];
  /** GSAP 缓动函数，默认 'power3.out' */
  ease?: string;
  /** 过渡动画时长（秒），默认 0.6 */
  duration?: number;
  /** 逐项入场延迟（秒），默认 0.05 */
  stagger?: number;
  /** 入场方向：'top' | 'bottom' | 'left' | 'right' | 'center' | 'random' */
  animateFrom?: 'top' | 'bottom' | 'left' | 'right' | 'center' | 'random';
  /** 悬停时是否缩放 */
  scaleOnHover?: boolean;
  /** 悬停缩放比例，默认 0.96 */
  hoverScale?: number;
  /** 入场时是否从模糊到清晰 */
  blurToFocus?: boolean;
  /** 悬停时是否显示色彩叠加 */
  colorShiftOnHover?: boolean;
  /** 点击回调（覆盖 url 跳转行为） */
  onItemClick?: (item: MasonryItem) => void;
}

/** 响应式断点匹配 Hook */
function useMedia(queries: string[], values: number[], defaultValue: number): number {
  const get = () => {
    const index = queries.findIndex((q) => {
      if (typeof window === 'undefined') return false;
      return window.matchMedia(q).matches;
    });
    return values[index] ?? defaultValue;
  };

  const [value, setValue] = useState<number>(get);

  useEffect(() => {
    const handler = () => setValue(get);
    queries.forEach((q) => window.matchMedia(q).addEventListener('change', handler));
    return () => queries.forEach((q) => window.matchMedia(q).removeEventListener('change', handler));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queries]);

  return value;
}

/** 容器尺寸测量 Hook */
function useMeasure(): [React.RefObject<HTMLDivElement>, { width: number; height: number }] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        const { width, height } = entry.contentRect;
        setSize({ width, height });
      }
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  return [ref, size];
}

/** 预加载图片 */
async function preloadImages(urls: string[]): Promise<void> {
  await Promise.all(
    urls.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.src = src;
          img.onload = () => resolve();
          img.onerror = () => resolve();
        }),
    ),
  );
}

const MasonryGrid: React.FC<MasonryGridProps> = ({
  items,
  ease = 'power3.out',
  duration = 0.6,
  stagger = 0.05,
  animateFrom = 'bottom',
  scaleOnHover = true,
  hoverScale = 0.96,
  blurToFocus = true,
  colorShiftOnHover = false,
  onItemClick,
}) => {
  const columns = useMedia(
    ['(min-width:1500px)', '(min-width:1000px)', '(min-width:600px)', '(min-width:400px)'],
    [5, 4, 3, 2],
    1,
  );

  const [containerRef, { width }] = useMeasure();
  const [imagesReady, setImagesReady] = useState(false);
  const prefersReducedMotion = useRef(
    typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false,
  ).current;

  const getInitialPosition = (item: { x: number; y: number; w: number; h: number }) => {
    const containerRect = containerRef.current?.getBoundingClientRect();
    if (!containerRect) return { x: item.x, y: item.y };

    let direction = animateFrom;

    if (animateFrom === 'random') {
      const directions: Array<'top' | 'bottom' | 'left' | 'right'> = ['top', 'bottom', 'left', 'right'];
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

  useEffect(() => {
    preloadImages(items.map((i) => i.img)).then(() => setImagesReady(true));
  }, [items]);

  const grid = useMemo(() => {
    if (!width) return [];

    const colHeights = new Array(columns).fill(0);
    const columnWidth = width / columns;

    return items.map((child) => {
      const col = colHeights.indexOf(Math.min(...colHeights));
      const x = columnWidth * col;
      const height = child.height / 2;
      const y = colHeights[col];

      colHeights[col] += height;

      return { ...child, x, y, w: columnWidth, h: height };
    });
  }, [columns, items, width]);

  const hasMounted = useRef(false);

  useLayoutEffect(() => {
    if (!imagesReady) return;

    grid.forEach((item, index) => {
      const selector = `[data-key="${item.id}"]`;
      const animationProps = {
        x: item.x,
        y: item.y,
        width: item.w,
        height: item.h,
      };

      if (!hasMounted.current) {
        if (prefersReducedMotion) {
          gsap.set(selector, {
            opacity: 1,
            ...animationProps,
          });
        } else {
          const initialPos = getInitialPosition(item);
          const initialState = {
            opacity: 0,
            x: initialPos.x,
            y: initialPos.y,
            width: item.w,
            height: item.h,
            ...(blurToFocus && { filter: 'blur(10px)' }),
          };

          gsap.fromTo(
            selector,
            initialState,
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
          duration: prefersReducedMotion ? 0 : duration,
          ease,
          overwrite: 'auto',
        });
      }
    });

    hasMounted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, imagesReady, stagger, animateFrom, blurToFocus, duration, ease, prefersReducedMotion]);

  const handleMouseEnter = (_e: React.MouseEvent, item: MasonryItem) => {
    if (prefersReducedMotion) return;
    const selector = `[data-key="${item.id}"]`;

    if (scaleOnHover) {
      gsap.to(selector, {
        scale: hoverScale,
        duration: 0.3,
        ease: 'power2.out',
      });
    }

    if (colorShiftOnHover) {
      const overlay = document.querySelector(`${selector} .masonry-color-overlay`);
      if (overlay) {
        gsap.to(overlay, { opacity: 0.3, duration: 0.3 });
      }
    }
  };

  const handleMouseLeave = (_e: React.MouseEvent, item: MasonryItem) => {
    if (prefersReducedMotion) return;
    const selector = `[data-key="${item.id}"]`;

    if (scaleOnHover) {
      gsap.to(selector, {
        scale: 1,
        duration: 0.3,
        ease: 'power2.out',
      });
    }

    if (colorShiftOnHover) {
      const overlay = document.querySelector(`${selector} .masonry-color-overlay`);
      if (overlay) {
        gsap.to(overlay, { opacity: 0, duration: 0.3 });
      }
    }
  };

  const handleClick = (item: MasonryItem) => {
    if (onItemClick) {
      onItemClick(item);
    } else if (item.url) {
      window.open(item.url, '_blank', 'noopener');
    }
  };

  return (
    <div ref={containerRef} className="masonry-list">
      {grid.map((item) => (
        <div
          key={item.id}
          data-key={item.id}
          className="masonry-item-wrapper"
          onClick={() => handleClick(item)}
          onMouseEnter={(e) => handleMouseEnter(e, item)}
          onMouseLeave={(e) => handleMouseLeave(e, item)}
        >
          {item.render ? (
            item.render(item)
          ) : (
            <div className="masonry-item-img" style={{ backgroundImage: `url(${item.img})` }}>
              {colorShiftOnHover && (
                <div className="masonry-color-overlay" />
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default MasonryGrid;
