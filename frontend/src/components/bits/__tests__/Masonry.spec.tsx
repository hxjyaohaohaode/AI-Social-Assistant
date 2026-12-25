/**
 * Masonry 冒烟测试：
 * 渲染成功 + 预加载 4s 超时放行后网格生成 + reduce-motion 分支（gsap.set 直出）。
 *
 * 说明：jsdom 中 Image 永不触发 onload，正好覆盖"超时放行"路径；
 * ResizeObserver / matchMedia 由 stub 提供。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import Masonry from '@/components/bits/Masonry';
import { stubMatchMedia, ResizeObserverStub } from './testUtils';

const ITEMS = [
  { id: '1', img: 'https://example.com/a.png', height: 300 },
  { id: '2', img: 'https://example.com/b.png', height: 500 },
  { id: '3', img: 'https://example.com/c.png', height: 420 },
];

describe('Masonry（bits）冒烟', () => {
  beforeEach(() => {
    stubMatchMedia();
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
    vi.useFakeTimers();
    cleanup();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('预加载 4s 超时放行后渲染全部网格项', async () => {
    const { container } = render(<Masonry items={ITEMS} />);
    // 图片加载被 jsdom 阻塞 → 推进 4s 触发超时放行
    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    expect(container.querySelector('[data-key="1"]')).toBeInTheDocument();
    expect(container.querySelector('[data-key="2"]')).toBeInTheDocument();
    expect(container.querySelector('[data-key="3"]')).toBeInTheDocument();
    expect(container.querySelectorAll('.bits-masonry__item').length).toBe(3);
  });

  it('预加载未超时前不渲染网格项（避免布局跳动）', async () => {
    const { container } = render(<Masonry items={ITEMS} />);
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(container.querySelector('[data-key="1"]')).toBeNull();
  });

  it('reduce-motion：超时放行后 gsap.set 直出（无入场位移动画、不崩溃）', async () => {
    stubMatchMedia({ '(prefers-reduced-motion: reduce)': true });
    const { container } = render(<Masonry items={ITEMS} />);
    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    const first = container.querySelector<HTMLDivElement>('[data-key="1"]');
    expect(first).toBeInTheDocument();
    // 直出分支：opacity 立即为 1（gsap.set），而非 fromTo 的初始 0
    expect(first?.style.opacity).toBe('1');
  });

  it('onItemClick 回调优先于 url 跳转', async () => {
    const onItemClick = vi.fn();
    const { container } = render(<Masonry items={ITEMS} onItemClick={onItemClick} />);
    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    const first = container.querySelector<HTMLDivElement>('[data-key="1"]');
    first?.click();
    expect(onItemClick).toHaveBeenCalledWith(ITEMS[0]);
  });
});
