/**
 * bits 组件测试工具：jsdom 环境缺失 API 的统一 stub
 *
 * 经实测（jsdom 30）：window.matchMedia / ResizeObserver / IntersectionObserver
 * 均不存在，需按用例显式 stub。
 */
import { vi } from 'vitest';

interface StubMql {
  matches: boolean;
  media: string;
  onchange: null;
  addListener: () => void;
  removeListener: () => void;
  addEventListener: () => void;
  removeEventListener: () => void;
  dispatchEvent: () => boolean;
}

/**
 * stub window.matchMedia。
 * @param matchesMap 查询串到 matches 的映射，未命中的查询一律 matches=false
 */
export const stubMatchMedia = (matchesMap: Record<string, boolean> = {}): void => {
  window.matchMedia = ((query: string): StubMql => ({
    matches: matchesMap[query] ?? false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
};

/** 立即回调一次固定尺寸的 ResizeObserver stub */
export class ResizeObserverStub {
  private callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(): void {
    this.callback(
      [{ contentRect: { width: 600, height: 800, top: 0, left: 0, bottom: 0, right: 0, x: 0, y: 0 } } as ResizeObserverEntry],
      {} as ResizeObserver,
    );
  }

  disconnect(): void {}

  unobserve(): void {}
}
