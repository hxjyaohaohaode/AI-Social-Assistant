/**
 * Radar 冒烟测试：
 * WebGL 不可用（jsdom）→ 运行时降级静态 SVG；移动端（粗指针）默认直出 SVG。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import Radar from '@/components/bits/Radar';
import { stubMatchMedia } from './testUtils';

describe('Radar（bits）冒烟', () => {
  beforeEach(() => {
    stubMatchMedia();
    cleanup();
  });

  it('WebGL 上下文不可用：运行时降级为静态 SVG 圆环', async () => {
    const { container } = render(<Radar />);
    await waitFor(() =>
      expect(container.querySelector('.bits-radar__fallback')).toBeInTheDocument(),
    );
    // ringCount=10 个同心环 + 1 个中心点
    expect(container.querySelectorAll('.bits-radar__fallback circle').length).toBe(11);
    // spokeCount=10 条辐条
    expect(container.querySelectorAll('.bits-radar__fallback line').length).toBe(10);
  });

  it('移动端（粗指针）：不初始化 WebGL，直接渲染 SVG 降级视图', () => {
    stubMatchMedia({ '(pointer: coarse)': true });
    const { container } = render(<Radar />);
    expect(container.querySelector('.bits-radar__fallback')).toBeInTheDocument();
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('mobileFallback=false：移动端仍尝试 WebGL（不可用再降级 SVG）', async () => {
    stubMatchMedia({ '(pointer: coarse)': true });
    const { container } = render(<Radar mobileFallback={false} />);
    await waitFor(() =>
      expect(container.querySelector('.bits-radar__fallback')).toBeInTheDocument(),
    );
  });

  it('自定义 ringCount/spokeCount 影响 SVG 结构', async () => {
    const { container } = render(<Radar ringCount={4} spokeCount={6} />);
    await waitFor(() =>
      expect(container.querySelector('.bits-radar__fallback')).toBeInTheDocument(),
    );
    expect(container.querySelectorAll('.bits-radar__fallback circle').length).toBe(5);
    expect(container.querySelectorAll('.bits-radar__fallback line').length).toBe(6);
  });
});
