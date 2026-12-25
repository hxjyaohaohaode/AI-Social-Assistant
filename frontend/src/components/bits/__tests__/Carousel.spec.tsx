/**
 * Carousel 冒烟测试：
 * 渲染成功 + 指示器交互 + 自定义图标 + autoplay 开关行为。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import Carousel from '@/components/bits/Carousel';
import { stubMatchMedia } from './testUtils';

const TWO_ITEMS = [
  { id: 1, title: '甲卡', description: '第一项' },
  { id: 2, title: '乙卡', description: '第二项' },
];

describe('Carousel（bits）冒烟', () => {
  beforeEach(() => {
    stubMatchMedia();
    cleanup();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('默认 items 渲染：五张卡 + 五个指示器', () => {
    const { container } = render(<Carousel />);
    expect(screen.getByText('文本动画')).toBeInTheDocument();
    expect(container.querySelectorAll('.bits-carousel__indicator').length).toBe(5);
  });

  it('指示器点击切换激活项（aria-current 联动）', () => {
    const { container } = render(<Carousel items={TWO_ITEMS} />);
    const indicators = container.querySelectorAll<HTMLButtonElement>('.bits-carousel__indicator');
    expect(indicators[0]?.getAttribute('aria-current')).toBe('true');
    fireEvent.click(indicators[1]!);
    expect(indicators[1]?.getAttribute('aria-current')).toBe('true');
    expect(indicators[0]?.getAttribute('aria-current')).toBe('false');
  });

  it('自定义 lucide 图标节点透传渲染', () => {
    render(
      <Carousel
        items={[{ id: 1, title: 'T', description: 'd', icon: <i data-testid="custom-icon" /> }]}
      />,
    );
    expect(screen.getByTestId('custom-icon')).toBeInTheDocument();
  });

  it('autoplay 默认关闭：推进 3s 后不切换', async () => {
    vi.useFakeTimers();
    const { container } = render(<Carousel items={TWO_ITEMS} />);
    const indicators = container.querySelectorAll<HTMLButtonElement>('.bits-carousel__indicator');
    await act(async () => {
      vi.advanceTimersByTime(3100);
    });
    expect(indicators[0]?.getAttribute('aria-current')).toBe('true');
  });

  it('autoplay=true：按 autoplayDelay 自动前进', async () => {
    vi.useFakeTimers();
    const { container } = render(
      <Carousel items={TWO_ITEMS} autoplay autoplayDelay={1000} />,
    );
    const indicators = container.querySelectorAll<HTMLButtonElement>('.bits-carousel__indicator');
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(indicators[1]?.getAttribute('aria-current')).toBe('true');
  });
});
