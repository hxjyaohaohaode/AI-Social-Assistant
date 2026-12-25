/**
 * Stack 冒烟测试：
 * 渲染成功 + 顶卡识别 + mobileClickOnly 指针语义（粗/细指针点击行为差异）+ 置后轮换。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import Stack from '@/components/bits/Stack';
import { stubMatchMedia } from './testUtils';

const THREE_CARDS = [
  { id: 'a', content: <div>卡片A</div> },
  { id: 'b', content: <div>卡片B</div> },
  { id: 'c', content: <div>卡片C</div> },
];

const getCards = (container: HTMLElement): NodeListOf<HTMLElement> =>
  container.querySelectorAll('.bits-stack__card');

describe('Stack（bits）冒烟', () => {
  beforeEach(() => {
    // 默认模拟细指针（鼠标）环境
    stubMatchMedia({ '(pointer: coarse)': false });
    cleanup();
  });

  it('渲染全部卡片，首卡为顶卡（is-top）', () => {
    const { container } = render(<Stack items={THREE_CARDS} />);
    const cards = getCards(container);
    expect(cards.length).toBe(3);
    expect(cards[0]?.className).toContain('is-top');
    expect(cards[0]?.textContent).toContain('卡片A');
  });

  it('细指针 + mobileClickOnly（默认）：点击顶卡不置后（仅拖拽可置后）', () => {
    const onSendToBack = vi.fn();
    const { container } = render(<Stack items={THREE_CARDS} onSendToBack={onSendToBack} />);
    fireEvent.click(getCards(container)[0]!);
    expect(onSendToBack).not.toHaveBeenCalled();
    expect(getCards(container)[0]?.textContent).toContain('卡片A');
  });

  it('mobileClickOnly=false：任何指针设备点击顶卡即置后', () => {
    const onSendToBack = vi.fn();
    const { container } = render(
      <Stack items={THREE_CARDS} onSendToBack={onSendToBack} mobileClickOnly={false} />,
    );
    fireEvent.click(getCards(container)[0]!);
    expect(onSendToBack).toHaveBeenCalledWith('a');
    const cards = getCards(container);
    expect(cards[0]?.textContent).toContain('卡片B');
    expect(cards[0]?.className).toContain('is-top');
  });

  it('粗指针（触屏）环境：点击顶卡默认置后', () => {
    stubMatchMedia({ '(pointer: coarse)': true });
    const onSendToBack = vi.fn();
    const { container } = render(<Stack items={THREE_CARDS} onSendToBack={onSendToBack} />);
    fireEvent.click(getCards(container)[0]!);
    expect(onSendToBack).toHaveBeenCalledTimes(1);
    expect(getCards(container)[0]?.textContent).toContain('卡片B');
  });

  it('连续置后形成循环轮换（a→b→c→a）', () => {
    const { container } = render(<Stack items={THREE_CARDS} mobileClickOnly={false} />);
    fireEvent.click(getCards(container)[0]!); // a 置后
    fireEvent.click(getCards(container)[0]!); // b 置后
    fireEvent.click(getCards(container)[0]!); // c 置后 → a 回到顶
    expect(getCards(container)[0]?.textContent).toContain('卡片A');
  });
});
