/**
 * LazyImage —— 图片懒加载组件（任务4.1）
 *
 * 设计意图（依据《界面设计规范.md》第六章 动效与微交互）：
 *   1. 基于 IntersectionObserver API，仅在图片进入可视区域时加载
 *   2. 支持 placeholder（骨架屏 / 低质量占位图）
 *   3. 支持 error 状态（加载失败显示默认图）
 *   4. 支持 WebP 格式自动转换（若浏览器支持且后端提供 .webp 版本）
 *   5. 渐进式加载动画：图片加载完成后从模糊到清晰过渡
 *
 * 与 utils/performance.tsx useLazyImage 的关系：
 *   - useLazyImage 为基础 Hook 版（仅返回 ref + src）
 *   - LazyImage 为完整组件版（含 placeholder/error/WebP/动画）
 *
 * 使用方式：
 *   <LazyImage src="https://..." alt="..." width={200} height={150} />
 *
 * 信息时效：截至 2026-07-19
 * 来源：Intersection Observer API — https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Skeleton } from 'antd';
import { spring, duration } from '@/theme/tokens';

export interface LazyImageProps {
  /** 原始图片地址 */
  src: string;
  /** 替代文本（必填，遵循可访问性承诺） */
  alt: string;
  /** 宽度（数字按 px，字符串按 CSS 单位） */
  width?: number | string;
  /** 高度（数字按 px，字符串按 CSS 单位） */
  height?: number | string;
  /** 占位模式：skeleton 骨架屏 / blur 模糊缩略图 / none 无占位 */
  placeholder?: 'skeleton' | 'blur' | 'none';
  /** 低质量占位图 URL（仅 placeholder=blur 时生效） */
  blurSrc?: string;
  /** 加载失败时的默认图 URL（不提供则显示文字"图片加载失败"） */
  fallbackSrc?: string;
  /** 是否自动追加 WebP 版本请求（默认 true） */
  autoWebP?: boolean;
  /** 图片加载模式：lazy（默认）/ eager / sync */
  loading?: 'lazy' | 'eager';
  /** 解码模式：async（默认）/ sync / auto */
  decoding?: 'async' | 'sync' | 'auto';
  /** object-fit 样式（默认 cover） */
  objectFit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down';
  /** 圆角（默认 0） */
  borderRadius?: number;
  /** className */
  className?: string;
  /** style */
  style?: React.CSSProperties;
  /** 加载完成回调 */
  onLoad?: () => void;
  /** 加载失败回调 */
  onError?: (error: unknown) => void;
}

/** 检测浏览器是否支持 WebP */
let webpSupported: boolean | null = null;
async function checkWebPSupport(): Promise<boolean> {
  if (webpSupported !== null) return webpSupported;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    webpSupported = false;
    return false;
  }
  return new Promise<boolean>((resolve) => {
    const testImg = new Image();
    testImg.onload = () => {
      webpSupported = testImg.width > 0 && testImg.height > 0;
      resolve(webpSupported);
    };
    testImg.onerror = () => {
      webpSupported = false;
      resolve(false);
    };
    testImg.src =
      'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';
  });
}

/** 将图片 URL 转换为 WebP 版本（仅同源 URL 且未已是 WebP 时转换） */
async function toWebPUrl(src: string): Promise<string> {
  if (src.endsWith('.webp')) return src;
  const supported = await checkWebPSupport();
  if (!supported) return src;
  // 简单策略：在 URL 后追加 ?format=webp（后端需支持该参数）
  // 实际项目中应根据后端能力调整，如 OSS 需追加 ?x-oss-process=image/format,webp
  try {
    const url = new URL(src, window.location.origin);
    if (url.origin !== window.location.origin) return src; // 跨域不转换
    url.searchParams.set('format', 'webp');
    return url.toString();
  } catch {
    return src;
  }
}

const LazyImage: React.FC<LazyImageProps> = ({
  src,
  alt,
  width = '100%',
  height = '100%',
  placeholder = 'skeleton',
  blurSrc,
  fallbackSrc,
  autoWebP = true,
  loading = 'lazy',
  decoding = 'async',
  objectFit = 'cover',
  borderRadius = 0,
  className,
  style,
  onLoad,
  onError,
}) => {
  const [resolvedSrc, setResolvedSrc] = useState<string>(src);
  const [isVisible, setIsVisible] = useState<boolean>(false);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);
  const observerRef = useRef<IntersectionObserver | null>(null);

  // 解析 WebP URL
  useEffect(() => {
    let cancelled = false;
    if (!autoWebP) {
      setResolvedSrc(src);
      return;
    }
    void toWebPUrl(src).then((url) => {
      if (!cancelled) setResolvedSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [src, autoWebP]);

  // IntersectionObserver：进入可视区才触发加载
  const observe = useCallback((element: HTMLDivElement | null) => {
    if (observerRef.current) {
      observerRef.current.disconnect();
      observerRef.current = null;
    }
    if (!element || loading === 'eager') {
      // eager 模式立即触发
      setIsVisible(true);
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      // 不支持时降级为立即加载
      setIsVisible(true);
      return;
    }
    observerRef.current = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsVisible(true);
            observerRef.current?.disconnect();
            observerRef.current = null;
          }
        });
      },
      { rootMargin: '50px' },
    );
    observerRef.current.observe(element);
  }, [loading]);

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    };
  }, []);

  const handleLoad = useCallback(() => {
    setIsLoaded(true);
    onLoad?.();
  }, [onLoad]);

  const handleError = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
      if (fallbackSrc && resolvedSrc !== fallbackSrc) {
        // 降级到 fallbackSrc
        setResolvedSrc(fallbackSrc);
        return;
      }
      setHasError(true);
      onError?.(e);
    },
    [fallbackSrc, resolvedSrc, onError],
  );

  /** 渲染占位层 */
  const renderPlaceholder = (): React.ReactNode => {
    if (placeholder === 'none') return null;
    if (placeholder === 'blur' && blurSrc) {
      return (
        <img
          src={blurSrc}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit,
            filter: 'blur(20px)',
            transform: 'scale(1.1)',
            opacity: isLoaded ? 0 : 1,
            transition: `opacity ${duration.small}ms ${spring.medium}`,
          }}
        />
      );
    }
    return (
      <Skeleton.Image
        active
        style={{
          width: '100%',
          height: '100%',
          borderRadius: 0,
        }}
      />
    );
  };

  return (
    <div
      ref={observe}
      className={className}
      style={{
        position: 'relative',
        width,
        height,
        borderRadius,
        overflow: 'hidden',
        background: 'var(--color-bg-elevated, #F5F3EF)',
        ...style,
      }}
    >
      {/* 占位层 */}
      {!isLoaded && !hasError && renderPlaceholder()}

      {/* 实际图片：仅在可见时渲染 img 标签触发加载 */}
      {isVisible && !hasError && (
        <img
          src={resolvedSrc}
          alt={alt}
          loading={loading}
          decoding={decoding}
          onLoad={handleLoad}
          onError={handleError}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit,
            opacity: isLoaded ? 1 : 0,
            transition: `opacity ${duration.small}ms ${spring.medium}`,
          }}
        />
      )}

      {/* 错误状态 */}
      {hasError && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--color-text-tertiary, #8E8D89)',
            fontSize: 12,
            background: 'var(--color-bg-elevated, #F5F3EF)',
          }}
          role="img"
          aria-label={`图片加载失败: ${alt}`}
        >
          图片加载失败
        </div>
      )}
    </div>
  );
};

export default LazyImage;
