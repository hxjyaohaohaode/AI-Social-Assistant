/**
 * 预加载策略服务（任务5.3）
 *
 * 设计意图：
 *   1. 鼠标 hover 菜单项时预加载对应页面 chunk
 *   2. 利用 requestIdleCallback 在空闲时间预加载
 *   3. 支持优先级（high = 立即 / idle = 空闲 / visible = 可视时）
 *   4. 防止重复预加载相同资源
 *
 * 与 utils/performance.tsx preloadRoute 的关系：
 *   - preloadRoute 为基础函数，仅封装 requestIdleCallback
 *   - 本服务增加：去重 / 优先级 / 路由表配置
 *
 * 使用方式：
 *   import { preload, preloadOnHover } from '@/services/preload';
 *   preload('/content/list', 'idle');
 *   <a onMouseEnter={() => preloadOnHover('/content/list')}>...</a>
 *
 * 信息时效：截至 2026-07-19
 */
import { preloadRoute } from '@/utils/performance';

/** 预加载优先级 */
export type PreloadPriority = 'high' | 'idle' | 'visible';

/** 预加载配置 */
export interface PreloadOptions {
    /** 优先级（默认 idle） */
    priority?: PreloadPriority;
    /** 强制重新加载（忽略已加载标记，默认 false） */
    force?: boolean;
}

/** 已预加载的资源 URL 集合（避免重复预加载） */
const preloadedSet = new Set<string>();
/** 进行中的预加载 Promise */
const inflightMap = new Map<string, Promise<unknown>>();

/** 路由路径 -> 动态 import 函数 映射 */
const routeImportMap = new Map<string, () => Promise<unknown>>();

/**
 * 注册路由预加载映射
 *
 * 在应用启动时调用一次，注册所有可预加载的路由
 */
export function registerRoutePreload(routes: Array<{ path: string; importFn: () => Promise<unknown> }>): void {
    for (const { path, importFn } of routes) {
        routeImportMap.set(path, importFn);
    }
}

/**
 * 立即预加载（high 优先级）
 * 用于关键路径的并行预加载
 */
function preloadImmediate(key: string, importFn: () => Promise<unknown>): Promise<unknown> {
    if (preloadedSet.has(key)) return Promise.resolve();
    const inflight = inflightMap.get(key);
    if (inflight) return inflight;

    const promise = importFn()
        .then((module) => {
            preloadedSet.add(key);
            inflightMap.delete(key);
            return module;
        })
        .catch((error) => {
            // 预加载失败：清理 inflight，允许下次重试
            inflightMap.delete(key);
            // 静默失败，不影响业务
            console.warn('[preload] 失败:', key, error);
        });

    inflightMap.set(key, promise);
    return promise;
}

/**
 * 空闲时预加载（idle 优先级）
 * 使用 requestIdleCallback 在浏览器空闲时间预加载
 */
function preloadIdle(key: string, importFn: () => Promise<unknown>): Promise<unknown> {
    if (preloadedSet.has(key)) return Promise.resolve();
    if (inflightMap.has(key)) return inflightMap.get(key)!;

    if (typeof window === 'undefined') {
        return preloadImmediate(key, importFn);
    }

    // 使用 preloadRoute 的 requestIdleCallback 逻辑
    return new Promise<unknown>((resolve) => {
        preloadRoute(() => preloadImmediate(key, importFn).then(resolve));
    });
}

/**
 * 预加载路由
 *
 * @param path 路由路径（需通过 registerRoutePreload 注册）
 * @param options 配置选项
 */
export function preload(
    path: string,
    options: PreloadOptions = {},
): Promise<unknown> {
    const { priority = 'idle', force = false } = options;

    if (!force && preloadedSet.has(path)) {
        return Promise.resolve();
    }

    const importFn = routeImportMap.get(path);
    if (!importFn) {
        // 未注册的路由路径：静默忽略
        // 注意：webpack 不支持完全动态的 import 表达式，必须在 registerRoutePreload 中显式注册
        return Promise.resolve();
    }

    if (force) {
        preloadedSet.delete(path);
    }

    switch (priority) {
        case 'high':
            return preloadImmediate(path, importFn);
        case 'idle':
            return preloadIdle(path, importFn);
        case 'visible':
            // visible 等同于 idle（实际可视性由调用方决定）
            return preloadIdle(path, importFn);
        default:
            return preloadIdle(path, importFn);
    }
}

/**
 * Hover 触发预加载
 *
 * 高阶函数：为菜单/链接的 onMouseEnter 提供预加载能力
 *
 * 使用方式：
 *   <a onMouseEnter={preloadOnHover('/content/list')}>...</a>
 *   // 或
 *   <a onMouseEnter={() => preloadOnHover('/content/list')}>...</a>
 */
export function preloadOnHover(
    path: string,
    options?: PreloadOptions,
): () => void {
    let triggered = false;
    return () => {
        // 同一 hover 期间不重复触发
        if (triggered) return;
        triggered = true;
        void preload(path, { priority: 'idle', ...options });
        // 500ms 后允许再次触发（应对鼠标快速进出场景）
        window.setTimeout(() => {
            triggered = false;
        }, 500);
    };
}

/**
 * 批量预加载多个路由
 *
 * 用于场景：用户在某个菜单组 hover 时，预加载该组下所有路由
 */
export function preloadBatch(
    paths: string[],
    options: PreloadOptions = {},
): Promise<unknown[]> {
    return Promise.all(paths.map((p) => preload(p, options)));
}

/**
 * 获取预加载状态
 */
export function getPreloadStatus(): {
    preloaded: string[];
    inflight: string[];
} {
    return {
        preloaded: Array.from(preloadedSet),
        inflight: Array.from(inflightMap.keys()),
    };
}

/**
 * 清空预加载状态（用于路由切换后释放内存）
 * 注意：已加载的 chunk 仍在浏览器缓存中，这里仅清理引用
 */
export function clearPreloadCache(): void {
    preloadedSet.clear();
    inflightMap.clear();
}
