import { useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { readPrefersReducedMotion } from './constants';

/**
 * 监听系统"减少动态效果"偏好，返回 ref 以避免触发重渲染。
 * 用户可能在运行时切换系统设置，因此需要持续监听变化。
 *
 * 设计意图：reduce motion 时，打字机跳过逐字延迟，直接显示已到达内容。
 * 返回 ref 而非 state，因为打字机 tick 在 setTimeout 闭包中读取，无需触发重渲染。
 */
export const usePrefersReducedMotion = (): MutableRefObject<boolean> => {
  const prefersReducedMotionRef = useRef<boolean>(readPrefersReducedMotion());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent): void => {
      prefersReducedMotionRef.current = e.matches;
    };
    // 优先使用标准 API，回退到已废弃的 addListener（旧版 Safari）
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, []);

  return prefersReducedMotionRef;
};
