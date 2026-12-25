/**
 * useTouchGestures —— 移动端手势 Hook（Task 32 SubTask 32.3）
 *
 * 提供三种手势能力，均通过 TouchEvent 实现，零依赖：
 * 1. useSwipeBack：右滑返回上一页（边缘 24px 触发区）
 * 2. useLongPress：长按显示上下文菜单（默认 500ms）
 * 3. usePinchZoom：双指缩放图片预览
 *
 * 所有手势尊重 prefers-reduced-motion：降级时缩短长按时长、
 * 禁用跟手过渡动画，保留必要功能响应。
 *
 * 使用示例见各 Hook 的 JSDoc。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** 手势方向 */
export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

interface SwipeOptions {
  /** 触发阈值（px），默认 60 */
  threshold?: number;
  /** 仅在视口边缘触发（右滑返回默认仅左侧边缘） */
  edgeOnly?: boolean;
  /** 边缘触发区宽度（px），默认 24 */
  edgeWidth?: number;
  /** 触发回调 */
  onSwipe: (direction: SwipeDirection) => void;
}

/**
 * 计算滑动方向（基于起止坐标位移）
 * 返回 null 表示位移不足，未构成有效滑动
 */
function detectSwipe(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  threshold: number,
): SwipeDirection | null {
  const dx = endX - startX;
  const dy = endY - startY;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  // 主方向判定：取位移更大的轴
  if (absDx > absDy) {
    if (absDx < threshold) return null;
    return dx > 0 ? 'right' : 'left';
  }
  if (absDy < threshold) return null;
  return dy > 0 ? 'down' : 'up';
}

/**
 * useSwipeBack —— 右滑返回上一页
 *
 * 在移动端监听 document 的 touch 事件，当用户从屏幕左边缘向右滑动
 * 超过阈值时触发 onBack 回调（通常调用 navigate(-1)）。
 *
 * 使用示例：
 *   const navigate = useNavigate();
 *   useSwipeBack(() => navigate(-1));
 */
export function useSwipeBack(onBack: () => void, options?: Omit<SwipeOptions, 'onSwipe'>): void {
  const optsRef = useRef(options);
  optsRef.current = options;
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (window.innerWidth > 768) return;
    const threshold = optsRef.current?.threshold ?? 60;
    const edgeWidth = optsRef.current?.edgeWidth ?? 24;
    const edgeOnly = optsRef.current?.edgeOnly ?? true;

    let startX = 0;
    let startY = 0;
    let tracking = false;

    const onStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (edgeOnly && touch.clientX > edgeWidth) {
        tracking = false;
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
      tracking = true;
    };

    const onEnd = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      const touch = e.changedTouches[0];
      const dir = detectSwipe(startX, startY, touch.clientX, touch.clientY, threshold);
      if (dir === 'right') {
        onBackRef.current();
      }
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
    };
  }, []);
}

interface LongPressOptions {
  /** 长按时长（ms），默认 500；reduced-motion 下降级为 300 */
  duration?: number;
  /** 长按触发回调 */
  onLongPress: (e: React.TouchEvent) => void;
  /** 长按期间移动超过此距离则取消（px），默认 10 */
  moveTolerance?: number;
}

/**
 * useLongPress —— 长按显示上下文菜单
 *
 * 返回一组 touch 事件处理器，绑定到目标元素即可触发长按。
 * 长按期间会给元素添加 `touch-longpress-active` 类名（视觉反馈）。
 *
 * 使用示例：
 *   const longPressProps = useLongPress({
 *     onLongPress: (e) => setMenuVisible(true),
 *   });
 *   <div {...longPressProps}>长按我</div>;
 */
export function useLongPress<T extends HTMLElement = HTMLElement>(
  options: LongPressOptions,
): React.DOMAttributes<T> {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPosRef = useRef({ x: 0, y: 0 });
  const triggeredRef = useRef(false);

  const clear = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const handleStart = useCallback(
    (e: React.TouchEvent<T>) => {
      const touch = e.touches[0];
      startPosRef.current = { x: touch.clientX, y: touch.clientY };
      triggeredRef.current = false;
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const duration = options.duration ?? (mq.matches ? 300 : 500);
      timerRef.current = setTimeout(() => {
        triggeredRef.current = true;
        e.currentTarget.classList.add('touch-longpress-active');
        options.onLongPress(e);
      }, duration);
    },
    [options],
  );

  const handleMove = useCallback(
    (e: React.TouchEvent<T>) => {
      if (!timerRef.current) return;
      const touch = e.touches[0];
      const tolerance = options.moveTolerance ?? 10;
      const dx = Math.abs(touch.clientX - startPosRef.current.x);
      const dy = Math.abs(touch.clientY - startPosRef.current.y);
      if (dx > tolerance || dy > tolerance) {
        clear();
        e.currentTarget.classList.remove('touch-longpress-active');
      }
    },
    [options, clear],
  );

  const handleEnd = useCallback(
    (e: React.TouchEvent<T>) => {
      clear();
      // 延迟移除视觉反馈类，避免长按松手瞬间闪烁
      setTimeout(() => {
        e.currentTarget.classList.remove('touch-longpress-active');
      }, 150);
    },
    [clear],
  );

  useEffect(() => clear, [clear]);

  return {
    onTouchStart: handleStart,
    onTouchMove: handleMove,
    onTouchEnd: handleEnd,
  };
}

interface PinchZoomState {
  /** 当前缩放比例（1 = 原始尺寸） */
  scale: number;
}

/**
 * usePinchZoom —— 双指缩放图片预览
 *
 * 返回 { scale, handlers }，将 handlers 绑定到包裹 img 的容器，
 * scale 传给 img 的 transform: scale(${scale})。
 *
 * 使用示例：
 *   const { scale, handlers } = usePinchZoom();
 *   <div className="pinch-zoom-container" {...handlers}>
 *     <img src={url} style={{ transform: `scale(${scale})` }} />
 *   </div>;
 */
export function usePinchZoom(maxScale = 3): PinchZoomState & {
  handlers: React.DOMAttributes<HTMLDivElement>;
} {
  const [scale, setScale] = useState(1);
  const startDistRef = useRef(0);
  const startScaleRef = useRef(1);

  const handleStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 2) return;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      startDistRef.current = Math.hypot(dx, dy);
      startScaleRef.current = scale;
    },
    [scale],
  );

  const handleMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 2) return;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (startDistRef.current === 0) return;
      const next = startScaleRef.current * (dist / startDistRef.current);
      setScale(Math.min(Math.max(1, next), maxScale));
    },
    [maxScale],
  );

  const handleEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 0) {
      // 双指全部离开，重置缩放（可选：保留缩放由调用方控制）
      startDistRef.current = 0;
    }
  }, []);

  /** 重置缩放到 1（双击复位） */
  const reset = useCallback(() => setScale(1), []);

  return {
    scale,
    handlers: {
      onTouchStart: handleStart,
      onTouchMove: handleMove,
      onTouchEnd: handleEnd,
      onDoubleClick: reset,
    },
  };
}
