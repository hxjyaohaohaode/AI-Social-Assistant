/**
 * useProximityHover —— 鼠标接近响应 Hook（LineSidebar 风格）
 *
 * 设计依据：优质前端部件组 17_侧边栏展示.md 的 LineSidebar 组件
 * 核心机制：单个 rAF 循环 + 帧率无关的指数平滑，驱动每个条目的 --effect (0..1)。
 *
 * 改进点（适配本项目）：
 * 1. 通过 CSS 变量 --proximity 暴露给 DOM，CSS 即可控制位移与色彩
 * 2. 鼠标离开容器时立即归零（不留尾巴）
 * 3. 尊重 prefers-reduced-motion（直接禁用动效）
 * 4. 仅在容器内追踪，性能开销极低
 *
 * 性能：60fps，仅操作 transform/opacity（规范 6.1）
 */
import { useCallback, useEffect, useRef } from 'react';

interface ProximityOptions {
  /** 触发响应的鼠标距离（px），距离 <= radius 时开始计算强度 */
  proximityRadius?: number;
  /** 最大水平位移（px），建议 2-4，规范要求"轻微位移" */
  maxShift?: number;
  /** 平滑时间常数（ms），越大越慢 */
  smoothing?: number;
  /** 衰减曲线 */
  falloff?: 'linear' | 'smooth' | 'sharp';
}

const FALLOFF_CURVES = {
  linear: (p: number) => p,
  smooth: (p: number) => p * p * (3 - 2 * p),
  sharp: (p: number) => p * p * p,
} as const;

/**
 * 为容器内每个 [data-proximity-item] 元素驱动 --proximity CSS 变量
 * 用法：
 *   const ref = useProximityHover({ proximityRadius: 100 });
 *   <nav ref={ref}>
 *     <button data-proximity-item>...</button>
 *   </nav>
 */
export const useProximityHover = <T extends HTMLElement = HTMLElement>(
  options: ProximityOptions = {},
) => {
  const {
    proximityRadius = 100,
    smoothing = 100,
    falloff = 'smooth',
  } = options;

  const containerRef = useRef<T | null>(null);
  const itemRefs = useRef<HTMLElement[]>([]);
  const targetsRef = useRef<number[]>([]);
  const currentRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const enabledRef = useRef<boolean>(true);

  // 检测用户偏好减少动态效果
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      enabledRef.current = !mq.matches;
    };
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  const runFrame = useCallback(
    (now: number) => {
      const dt = Math.min((now - lastTimeRef.current) / 1000, 0.05);
      lastTimeRef.current = now;
      const tau = Math.max(smoothing, 1) / 1000;
      const k = 1 - Math.exp(-dt / tau);

      let moving = false;
      const items = itemRefs.current;
      for (let i = 0; i < items.length; i++) {
        const el = items[i];
        if (!el) continue;
        const target = targetsRef.current[i] ?? 0;
        const cur = currentRef.current[i] ?? 0;
        const next = cur + (target - cur) * k;
        const settled = Math.abs(target - next) < 0.0015;
        const value = settled ? target : next;
        currentRef.current[i] = value;
        el.style.setProperty('--proximity', value.toFixed(4));
        if (!settled) moving = true;
      }

      rafRef.current = moving ? requestAnimationFrame(runFrame) : null;
    },
    [falloff, smoothing],
  );

  const startLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    lastTimeRef.current = performance.now();
    rafRef.current = requestAnimationFrame(runFrame);
  }, [runFrame]);

  const collectItems = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    itemRefs.current = Array.from(
      container.querySelectorAll<HTMLElement>('[data-proximity-item]'),
    );
    targetsRef.current = new Array(itemRefs.current.length).fill(0);
    currentRef.current = new Array(itemRefs.current.length).fill(0);
  }, []);

  const handlePointerMove = useCallback(
    (e: PointerEvent) => {
      if (!enabledRef.current) return;
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const pointerY = e.clientY - rect.top;
      const ease = FALLOFF_CURVES[falloff];
      const items = itemRefs.current;
      for (let i = 0; i < items.length; i++) {
        const el = items[i];
        if (!el) continue;
        const center = el.offsetTop + el.offsetHeight / 2 - container.offsetTop;
        const distance = Math.abs(pointerY - center);
        targetsRef.current[i] = ease(
          Math.max(0, 1 - distance / proximityRadius),
        );
      }
      startLoop();
    },
    [falloff, proximityRadius, startLoop],
  );

  const handlePointerLeave = useCallback(() => {
    targetsRef.current = targetsRef.current.map(() => 0);
    startLoop();
  }, [startLoop]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    collectItems();

    // MutationObserver 监听子节点变化（动态展开/折叠后重新收集）
    const observer = new MutationObserver(() => collectItems());
    observer.observe(container, { childList: true, subtree: true });

    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      observer.disconnect();
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [collectItems, handlePointerMove, handlePointerLeave]);

  return containerRef;
};
