import { useRef, useEffect, useCallback } from 'react';

/**
 * 跟踪式 Blob URL 管理 Hook。
 *
 * 从 video.tsx 提取，解决"组件卸载时释放所有 Blob URL"的内存泄漏问题。
 * 创建时登记到 Set，替换/移除时释放旧 URL，组件卸载时统一释放全部。
 *
 * 设计规范合规：单职责 Hook，主文件 ≤300 行。
 */
export function useTrackedBlobUrls() {
  const blobUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      blobUrlsRef.current.clear();
    };
  }, []);

  /** 创建并登记 Blob URL */
  const createTrackedBlobUrl = useCallback((file: File): string => {
    const url = URL.createObjectURL(file);
    blobUrlsRef.current.add(url);
    return url;
  }, []);

  /** 释放已登记的 Blob URL */
  const revokeTrackedBlobUrl = useCallback((url: string) => {
    if (url && blobUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      blobUrlsRef.current.delete(url);
    }
  }, []);

  return { createTrackedBlobUrl, revokeTrackedBlobUrl };
}
