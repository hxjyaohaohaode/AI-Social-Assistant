import { useCallback, useRef } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { MARKDOWN_CACHE_MAX } from './constants';

/**
 * Markdown 渲染器：marked 解析 + DOMPurify 消毒 + LRU 式缓存。
 *
 * 设计意图：打字机每次 tick 触发重渲染，缓存避免对历史消息重复执行
 * marked + DOMPurify 这两个相对昂贵的操作。缓存上限 200 条，
 * 超限时直接 clear（简单粗暴但有效，长对话场景下历史消息大概率不会再被渲染）。
 */
export const useMarkdownRenderer = (): ((text: string) => string) => {
  const cacheRef = useRef<Map<string, string>>(new Map());

  return useCallback((text: string): string => {
    if (!text) return '';

    const cached = cacheRef.current.get(text);
    if (cached !== undefined) return cached;

    let result: string;
    try {
      result = DOMPurify.sanitize(marked.parse(text) as string);
    } catch {
      // marked 解析失败时降级为纯文本消毒
      result = DOMPurify.sanitize(text);
    }

    if (cacheRef.current.size > MARKDOWN_CACHE_MAX) cacheRef.current.clear();
    cacheRef.current.set(text, result);
    return result;
  }, []);
};
