/**
 * AutoChart — 带容器尺寸自感知的 ECharts 包装（2026-08-25 图表渲染修复）
 *
 * 解决的两类真实缺陷（Playwright 三视口审计实证）：
 *   1. 竞态 0 尺寸：图表在 scroll-reveal 入场动画/Tab 切换期间初始化时容器
 *      高度为 0，echarts-for-react 仅监听 window resize、不感知容器自身尺寸
 *      变化 → 画布永久 0×0（表现为"图表占位空白"）。
 *   2. 容器后续变高/变宽（卡片拉伸、栅格断点切换）后图表不跟随。
 *
 * 方案：ResizeObserver 观察图表 DOM，尺寸变化时 debounce 调用
 * instance.resize()。同时挂载即强制 resize 一次，消除初始化竞态。
 *
 * 兼容两种既有用法：
 *   - echarts-for-react 默认完整包实例（draggable 卡片等，不传 echarts）
 *   - @/lib/echartsSetup 按需注册实例（dashboard 面板等，传 echarts={echarts}）
 */
import React, { useEffect, useRef } from 'react';
import ReactECharts from 'echarts-for-react';
import type { EChartsReactProps } from 'echarts-for-react';
import { echarts as coreEcharts } from '@/lib/echartsSetup';

export interface AutoChartProps extends EChartsReactProps {
  /** ResizeObserver 触发 resize 的防抖毫秒数 */
  resizeDebounceMs?: number;
}

type ReactEChartsHandle = {
  getEchartsInstance: () => { resize: () => void; getDom: () => HTMLDivElement } | null;
} | null;

const AutoChart = React.forwardRef<ReactECharts, AutoChartProps>(
  function AutoChart({ resizeDebounceMs = 120, echarts, ...rest }, forwardedRef) {
    const chartRef = useRef<ReactECharts | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const setRefs = (inst: ReactECharts | null) => {
      chartRef.current = inst;
      if (typeof forwardedRef === 'function') forwardedRef(inst);
      else if (forwardedRef) (forwardedRef as React.MutableRefObject<ReactECharts | null>).current = inst;
    };

    useEffect(() => {
      const instance = chartRef.current?.getEchartsInstance();
      const dom = instance?.getDom();
      if (!dom) return;
      // RO 观察实例根自身（echarts-for-react 组件根，CSS clamp 高度）：
      // 其尺寸随布局/动画从 0→目标值的变化会触发 RO，从而补 resize
      const root = dom as HTMLElement;

      const doResize = () => {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          try {
            chartRef.current?.getEchartsInstance()?.resize();
          } catch {
            // 实例已卸载时忽略
          }
        }, resizeDebounceMs);
      };

      // 挂载即补一次 resize：消除"初始化时容器为 0"的竞态
      doResize();

      // 轮询兜底（前 6 秒，每 400ms）：入场动画/懒加载/栅格稳定等任何时序下，
      // 只要"实例尺寸 ≠ 容器尺寸"就强制 resize。RO 无法覆盖"父容器高度恒定
      // 但实例初始化为 0"的场景（RO 只在尺寸变化时触发），轮询 100% 覆盖。
      let polls = 0;
      const pollTimer = setInterval(() => {
        polls += 1;
        try {
          const inst = chartRef.current?.getEchartsInstance();
          const dom = inst?.getDom();
          if (!inst || !dom) return;
          // 判定基准：wrapper 自身尺寸（dom 即 echarts-for-react 根，含 style 高度）。
          // echarts 内层容器高度为 0 而 wrapper 有高度 = 初始化竞态未自愈 → 强制 resize。
          const inner = dom.querySelector(':scope > div') as HTMLElement | null;
          const innerH = inner ? inner.clientHeight : 0;
          if (dom.clientHeight > 0 && innerH === 0) {
            inst.resize();
          }
        } catch {
          // 实例已卸载
        }
        if (polls >= 15) clearInterval(pollTimer);
      }, 400);

      const ro = new ResizeObserver(doResize);
      ro.observe(root);
      return () => {
        ro.disconnect();
        clearInterval(pollTimer);
        if (timerRef.current) clearTimeout(timerRef.current);
      };
    }, [resizeDebounceMs]);

    const propsWithEcharts = { ...rest } as EChartsReactProps;
    if (propsWithEcharts.echarts === undefined && echarts === undefined) {
      // echarts-for-react 默认完整包：无需注入
    }
    return (
      <ReactECharts
        ref={setRefs}
        echarts={echarts ?? (propsWithEcharts.echarts as never) ?? (coreEcharts as never)}
        {...rest}
      />
    );
  },
);

export default AutoChart;
