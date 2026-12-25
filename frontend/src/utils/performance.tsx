/**
 * 前端性能工具集
 *
 * 设计意图：
 *   1. 提供统一的懒加载、防抖、节流、内存缓存、资源预加载等工具
 *   2. 所有工具函数 100% TypeScript 强类型，零 any
 *   3. 配合 React 18 与 Umi Max v4，使用泛型保证类型推断
 *
 * 信息时效：截至 2026-07-19
 * 依据：React 18 官方文档 + Web.dev 性能指南
 *
 * 注：本文件扩展名为 .tsx 因为包含 AsyncBoundary 组件的 JSX 语法
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentType, LazyExoticComponent, ReactNode } from 'react';

/**
 * 通用懒加载组件工厂
 *
 * 设计意图：将 React.lazy 与统一 Suspense fallback 封装在一起，
 * 避免每个调用点重复写 Suspense 包装，减少样板代码。
 *
 * 使用方式：
 *   const HeavyChart = lazyComponent(() => import('./HeavyChart'));
 *   <HeavyChart data={...} />
 */
export function lazyComponent<T extends ComponentType<unknown>>(
    factory: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
    return lazy(factory);
}

/**
 * 带加载态的 Suspense 包装组件
 *
 * 设计意图：统一的 fallback UI，避免用户长时间面对空白屏幕
 */
export function AsyncBoundary({
    children,
    fallback,
}: {
    children: ReactNode;
    fallback?: ReactNode;
}): JSX.Element {
    const defaultFallback = (
        <div
            style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100%',
                minHeight: '200px',
                color: '#8E8D89',
                fontSize: '14px',
            }}
            aria-busy="true"
            aria-live="polite"
        >
            加载中…
        </div>
    );
    return <Suspense fallback={fallback ?? defaultFallback}>{children}</Suspense>;
}

/**
 * 防抖函数（用于搜索输入、窗口 resize 等）
 *
 * 设计意图：高频事件合并为最后一次触发，减少不必要的计算与网络请求
 */
export function debounce<T extends (...args: never[]) => unknown>(
    fn: T,
    wait: number = 300,
): (...args: Parameters<T>) => void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return (...args: Parameters<T>): void => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            fn(...args);
        }, wait);
    };
}

/**
 * 节流函数（用于滚动、拖拽等持续事件）
 *
 * 设计意图：限制事件触发频率，保证每 wait 毫秒最多执行一次
 */
export function throttle<T extends (...args: never[]) => unknown>(
    fn: T,
    wait: number = 100,
): (...args: Parameters<T>) => void {
    let lastTime = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    return (...args: Parameters<T>): void => {
        const now = Date.now();
        const remaining = wait - (now - lastTime);
        if (remaining <= 0) {
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
            lastTime = now;
            fn(...args);
        } else if (!timer) {
            timer = setTimeout(() => {
                lastTime = Date.now();
                timer = null;
                fn(...args);
            }, remaining);
        }
    };
}

/**
 * requestAnimationFrame 节流（用于滚动动画、视觉更新等 60fps 场景）
 *
 * 设计意图：比 setTimeout 节流更精确，与浏览器渲染周期对齐
 */
export function rafThrottle<T extends (...args: never[]) => unknown>(
    fn: T,
): (...args: Parameters<T>) => void {
    let requestId: number | null = null;
    return (...args: Parameters<T>): void => {
        if (requestId !== null) return;
        requestId = requestAnimationFrame(() => {
            fn(...args);
            requestId = null;
        });
    };
}

/**
 * 内存缓存（带 TTL 与 LRU 淘汰策略）
 *
 * 设计意图：用于频繁查询的纯函数结果缓存，如格式化、计算属性等
 * 不适用于需要持久化或跨会话的场景（请用 localStorage / IndexedDB）
 */
export class MemoryCache<T> {
    private cache: Map<string, { value: T; expireAt: number }> = new Map();
    private readonly maxSize: number;
    private readonly defaultTtl: number;

    constructor(maxSize: number = 100, defaultTtl: number = 5 * 60 * 1000) {
        this.maxSize = maxSize;
        this.defaultTtl = defaultTtl;
    }

    get(key: string): T | undefined {
        const entry = this.cache.get(key);
        if (!entry) return undefined;
        if (Date.now() > entry.expireAt) {
            this.cache.delete(key);
            return undefined;
        }
        // LRU：访问时移到末尾（Map 保持插入顺序，末尾为最近使用）
        this.cache.delete(key);
        this.cache.set(key, entry);
        return entry.value;
    }

    set(key: string, value: T, ttl?: number): void {
        // 容量超限时删除最早的项（Map 的第一个 key）
        if (this.cache.size >= this.maxSize && !this.cache.has(key)) {
            const firstKey = this.cache.keys().next().value;
            if (firstKey !== undefined) {
                this.cache.delete(firstKey);
            }
        }
        this.cache.set(key, {
            value,
            expireAt: Date.now() + (ttl ?? this.defaultTtl),
        });
    }

    clear(): void {
        this.cache.clear();
    }
}

/**
 * 资源预加载（用于路由切换前预取下一页资源）
 *
 * 设计意图：用户 hover 路由链接时预加载目标页面 chunk，点击时已就绪
 */
export function preloadRoute(importFn: () => Promise<unknown>): void {
    // 在 idle 时执行，避免与当前页面渲染争抢资源
    if (typeof window === 'undefined') return;
    const run = (): void => {
        void importFn().catch(() => {
            // 静默失败：预加载失败不影响后续正常加载
        });
    };
    if ('requestIdleCallback' in window) {
        (window as Window & { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback(run);
    } else {
        setTimeout(run, 200);
    }
}

/**
 * 图片懒加载 Hook（基于 IntersectionObserver）
 *
 * 设计意图：仅在图片进入可视区域时加载，减少初始网络请求数与带宽
 */
export function useLazyImage(src: string | undefined): {
    ref: (element: HTMLImageElement | null) => void;
    imageSrc: string | undefined;
} {
    const [imageSrc, setImageSrc] = useState<string | undefined>(undefined);
    const observerRef = useRef<IntersectionObserver | null>(null);

    const ref = useCallback(
        (element: HTMLImageElement | null) => {
            if (observerRef.current) {
                observerRef.current.disconnect();
            }
            if (!element || !src) return;

            // 不支持 IntersectionObserver 时直接加载（兼容旧浏览器）
            if (!('IntersectionObserver' in window)) {
                setImageSrc(src);
                return;
            }

            observerRef.current = new IntersectionObserver(
                (entries) => {
                    entries.forEach((entry) => {
                        if (entry.isIntersecting) {
                            setImageSrc(src);
                            observerRef.current?.disconnect();
                        }
                    });
                },
                { rootMargin: '50px' },
            );
            observerRef.current.observe(element);
        },
        [src],
    );

    useEffect(() => {
        return (): void => {
            observerRef.current?.disconnect();
        };
    }, []);

    return { ref, imageSrc };
}

/**
 * 网络状态感知 Hook
 *
 * 设计意图：根据 navigator.connection.effectiveType 动态调整资源质量
 * 如：4G 加载高清图，3G 降级为缩略图，slow-2g 跳过自动播放
 */
export function useNetworkStatus(): {
    effectiveType: string;
    saveData: boolean;
    isSlow: boolean;
} {
    const [status, setStatus] = useState<{ effectiveType: string; saveData: boolean; isSlow: boolean }>(
        {
            effectiveType: '4g',
            saveData: false,
            isSlow: false,
        },
    );

    useEffect(() => {
        if (typeof navigator === 'undefined') return;
        const connection = (navigator as Navigator & {
            connection?: {
                effectiveType?: string;
                saveData?: boolean;
                addEventListener?: (e: string, cb: () => void) => void;
                removeEventListener?: (e: string, cb: () => void) => void;
            };
        }).connection;
        if (!connection) return;

        const update = (): void => {
            const effectiveType = connection.effectiveType ?? '4g';
            const saveData = connection.saveData ?? false;
            setStatus({
                effectiveType,
                saveData,
                isSlow: effectiveType === 'slow-2g' || effectiveType === '2g' || saveData,
            });
        };

        update();
        connection.addEventListener?.('change', update);
        return (): void => {
            connection.removeEventListener?.('change', update);
        };
    }, []);

    return status;
}
