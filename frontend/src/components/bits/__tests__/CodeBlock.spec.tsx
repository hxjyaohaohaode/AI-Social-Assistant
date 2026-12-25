/**
 * CodeBlock 冒烟测试：
 * 渲染成功 + writing/直出分支 + 复制成功反馈 + reduce-motion 直出与完成回调。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import CodeBlock from '@/components/bits/CodeBlock';
import { stubMatchMedia } from './testUtils';

describe('CodeBlock（bits）冒烟', () => {
  beforeEach(() => {
    stubMatchMedia();
    cleanup();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writing=false：直出完整代码 + 玻璃头（语言标签与复制按钮）', () => {
    const { container } = render(<CodeBlock code="const a = 1;" lang="ts" />);
    expect(container.querySelector('.bits-code-block__code')?.textContent).toBe(
      'const a = 1;',
    );
    expect(screen.getByText('ts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制代码' })).toBeInTheDocument();
  });

  it('writing=true：渲染注入光标，初始未注入全部字符', () => {
    const { container } = render(<CodeBlock code="abcdefg" writing duration={60000} />);
    expect(container.querySelector('.bits-code-block__caret')).toBeInTheDocument();
    // duration 极长 → 初始注入量远小于全长
    expect(container.querySelector('.bits-code-block__code')?.textContent?.length ?? 0).toBeLessThan(
      'abcdefg'.length,
    );
  });

  it('token 高亮：关键字/注释/字符串分色渲染', () => {
    const { container } = render(
      <CodeBlock code={'const s = "hi"; // note'} lang="ts" />,
    );
    expect(container.querySelector('.bits-code-block__t--keyword')?.textContent).toBe('const');
    expect(container.querySelector('.bits-code-block__t--string')?.textContent).toBe('"hi"');
    expect(container.querySelector('.bits-code-block__t--comment')?.textContent).toBe('// note');
  });

  it('reduce-motion：直出完整代码并触发 onComplete（无逐字注入）', async () => {
    stubMatchMedia({ '(prefers-reduced-motion: reduce)': true });
    const onComplete = vi.fn();
    const { container } = render(
      <CodeBlock code="hello" writing duration={5000} onComplete={onComplete} />,
    );
    expect(container.querySelector('.bits-code-block__code')?.textContent).toBe('hello');
    expect(container.querySelector('.bits-code-block__caret')).toBeNull();
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
  });

  it('复制成功反馈：clipboard 写入 + 状态切换为已复制', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const { container } = render(<CodeBlock code="x = 1" />);
    fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '已复制' })).toBeInTheDocument(),
    );
    expect(writeText).toHaveBeenCalledWith('x = 1');
    expect(container.querySelector('.is-copied')).toBeInTheDocument();
  });
});
