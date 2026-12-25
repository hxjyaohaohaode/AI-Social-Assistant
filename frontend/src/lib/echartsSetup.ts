/**
 * ECharts 按需注册入口
 *
 * 设计意图：echarts-for-react 默认导入完整 echarts 包（~1MB），
 * 此处仅注册项目实际使用的图表类型与组件，将 bundle 体积降至 ~200KB。
 *
 * 使用方式：
 *   import { ReactEChartsCore, echarts } from '@/lib/echartsSetup';
 *   <ReactEChartsCore echarts={echarts} option={option} />
 *
 * 新增图表类型时，在此文件追加 import 与 echarts.use 注册，不可在使用处单独注册，
 * 避免多处注册导致 tree-shaking 失效。
 */
import * as echarts from 'echarts/core';
import { LineChart, PieChart, BarChart, RadarChart, HeatmapChart, FunnelChart, GaugeChart } from 'echarts/charts';
import {
  TooltipComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  DataZoomComponent,
  CalendarComponent,
  VisualMapComponent,
  RadarComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
    GaugeChart,
  LineChart,
  PieChart,
  BarChart,
  RadarChart,
  HeatmapChart,
  FunnelChart,
  TooltipComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  DataZoomComponent,
  CalendarComponent,
  VisualMapComponent,
  RadarComponent,
  CanvasRenderer,
]);

export { echarts };
export { default as ReactEChartsCore } from 'echarts-for-react/lib/core';
