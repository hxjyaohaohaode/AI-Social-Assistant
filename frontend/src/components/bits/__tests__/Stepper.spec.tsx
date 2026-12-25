/**
 * Stepper 冒烟测试：
 * 渲染成功 + 导航回调（back/next/complete）+ renderStepIndicator + 按钮 props 透传。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import Stepper, { Step } from '@/components/bits/Stepper';
import { stubMatchMedia } from './testUtils';

const ThreeSteps = (
  <Stepper>
    <Step>第一步内容</Step>
    <Step>第二步内容</Step>
    <Step>第三步内容</Step>
  </Stepper>
);

describe('Stepper（bits）冒烟', () => {
  beforeEach(() => {
    stubMatchMedia();
    cleanup();
  });

  it('渲染初始步骤内容、指示器与底部按钮', () => {
    render(ThreeSteps);
    expect(screen.getAllByText('第一步内容').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: '继续' })).toBeInTheDocument();
    // 第一步无「上一步」按钮
    expect(screen.queryByRole('button', { name: '上一步' })).not.toBeInTheDocument();
  });

  it('next：步骤前进并触发 onStepChange；back：返回并再次回调', () => {
    const onStepChange = vi.fn();
    const { container } = render(
      <Stepper onStepChange={onStepChange}>
        <Step>甲</Step>
        <Step>乙</Step>
        <Step>丙</Step>
      </Stepper>,
    );
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    expect(onStepChange).toHaveBeenLastCalledWith(2);
    expect(screen.getAllByText('乙').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '上一步' }));
    expect(onStepChange).toHaveBeenLastCalledWith(1);
    expect(screen.getAllByText('甲').length).toBeGreaterThan(0);
    // 指示器数量与步骤数一致
    expect(container.querySelectorAll('.bits-stepper__indicator').length).toBe(3);
  });

  it('最后一步点击「完成」→ onFinalStepCompleted 且按钮区收起', () => {
    const onFinalStepCompleted = vi.fn();
    render(
      <Stepper onFinalStepCompleted={onFinalStepCompleted}>
        <Step>一</Step>
        <Step>二</Step>
      </Stepper>,
    );
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    fireEvent.click(screen.getByRole('button', { name: '完成' }));
    expect(onFinalStepCompleted).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renderStepIndicator：自定义指示器接管默认渲染', () => {
    render(
      <Stepper
        renderStepIndicator={({ step, currentStep, onStepClick }) => (
          <button
            type="button"
            key={step}
            data-testid={`custom-ind-${step}`}
            onClick={() => onStepClick(step)}
          >
            {step === currentStep ? `当前${step}` : `跳到${step}`}
          </button>
        )}
      >
        <Step>一</Step>
        <Step>二</Step>
      </Stepper>,
    );
    expect(screen.getByTestId('custom-ind-1')).toHaveTextContent('当前1');
    expect(screen.getByTestId('custom-ind-2')).toHaveTextContent('跳到2');
    fireEvent.click(screen.getByTestId('custom-ind-2'));
    expect(screen.getByTestId('custom-ind-2')).toHaveTextContent('当前2');
  });

  it('back/nextButtonProps 透传到对应按钮', () => {
    render(
      <Stepper
        // data-* 属性不在 ButtonHTMLAttributes 字面量类型内（TS excess check），
        // 测试场景断言需要 testid，用类型断言放行（运行时 React 原样透传 data-*）
        backButtonProps={
          { 'data-testid': 'back-btn', title: '返回上一步' } as React.ButtonHTMLAttributes<HTMLButtonElement>
        }
        nextButtonProps={
          { 'data-testid': 'next-btn' } as React.ButtonHTMLAttributes<HTMLButtonElement>
        }
      >
        <Step>一</Step>
        <Step>二</Step>
      </Stepper>,
    );
    expect(screen.getByTestId('next-btn')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('next-btn'));
    const back = screen.getByTestId('back-btn');
    expect(back).toBeInTheDocument();
    expect(back).toHaveAttribute('title', '返回上一步');
  });

  it('disableStepIndicators：指示器点击不切换步骤', () => {
    const onStepChange = vi.fn();
    const { container } = render(
      <Stepper onStepChange={onStepChange} disableStepIndicators>
        <Step>一</Step>
        <Step>二</Step>
      </Stepper>,
    );
    const indicators = container.querySelectorAll('.bits-stepper__indicator');
    indicators[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onStepChange).not.toHaveBeenCalled();
  });
});
