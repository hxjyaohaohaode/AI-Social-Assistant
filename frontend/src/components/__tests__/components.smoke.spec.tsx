/**
 * 组件冒烟测试（Task 6.1.2-c，jsdom + @testing-library/react）
 *
 * 覆盖：EmptyState（Task 1.2 增强组件）与 ShortcutHelp（任务 4.4 组件）
 * 渲染不崩溃、关键交互（重试按钮/关闭/开关）可触发。
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import React from 'react';
import EmptyState from '@/components/EmptyState';
import ShortcutHelp from '@/components/ShortcutHelp';

describe('EmptyState 冒烟（UX 任务 1.2）', () => {
  it('preset=no-data 渲染预设标题与描述（含语义插画）', () => {
    render(<EmptyState preset="no-data" />);
    expect(screen.getAllByText('暂无数据').length).toBeGreaterThan(0); // 插画 <title> 与标题文本同名，故允许多处命中
    expect(screen.getByText(/当前列表还没有数据/)).toBeInTheDocument();
    cleanup();
  });

  it('preset 之上 title/description 显式覆盖', () => {
    render(<EmptyState preset="error" title="自定义标题" description="自定义描述" />);
    expect(screen.getByText('自定义标题')).toBeInTheDocument();
    expect(screen.getByText('自定义描述')).toBeInTheDocument();
    cleanup();
  });

  it('onRetry + retryText → 渲染重试按钮且点击触发回调', () => {
    const onRetry = vi.fn();
    render(<EmptyState preset="error" onRetry={onRetry} retryText="再试一次" />);
    fireEvent.click(screen.getByRole('button', { name: '再试一次' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it('无 onRetry → 不渲染重试按钮（避免无意义按钮）', () => {
    render(<EmptyState preset="error" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    cleanup();
  });

  it('自定义 image 节点优先于预设插画', () => {
    render(<EmptyState preset="no-data" image={<div data-testid="custom-img">IMG</div>} />);
    expect(screen.getByTestId('custom-img')).toBeInTheDocument();
    cleanup();
  });

  it('children 操作区渲染', () => {
    render(
      <EmptyState>
        <button type="button">去创建</button>
      </EmptyState>,
    );
    expect(screen.getByRole('button', { name: '去创建' })).toBeInTheDocument();
    cleanup();
  });
});

describe('ShortcutHelp 冒烟（任务 4.4）', () => {
  it('open=false → 不渲染对话框', () => {
    const { container } = render(<ShortcutHelp open={false} onClose={() => {}} />);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    cleanup();
  });

  it('open=true → 渲染分组快捷键面板与 kbd 键位', () => {
    render(<ShortcutHelp open onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-label', '快捷键帮助');
    // 默认快捷键表内存在 kbd 键位展示
    expect(dialog.querySelectorAll('kbd').length).toBeGreaterThan(0);
    cleanup();
  });

  it('点击关闭按钮触发 onClose', () => {
    const onClose = vi.fn();
    render(<ShortcutHelp open onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it('重置为默认按钮可点击（清空禁用状态）', () => {
    render(<ShortcutHelp open onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '重置为默认' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    cleanup();
  });

  it('onDisabledChange 在挂载时同步初始禁用集合', () => {
    const onDisabledChange = vi.fn();
    render(<ShortcutHelp open onClose={() => {}} onDisabledChange={onDisabledChange} />);
    expect(onDisabledChange).toHaveBeenCalledWith(new Set());
    cleanup();
  });
});