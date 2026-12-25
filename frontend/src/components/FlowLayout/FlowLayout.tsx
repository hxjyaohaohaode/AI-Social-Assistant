import type { FC } from 'react';
import { useFlowLayoutEngine } from './useFlowLayoutEngine';
import type { FlowLayoutProps } from './types';
import './FlowLayout.css';

/**
 * FlowLayout —— 流式光带视觉效果组件
 *
 * 基于 React Bits LaserFlow 改造：
 * 1. 重命名 LaserFlow → FlowLayout，保持着色器逻辑不变
 * 2. 背景透明化：renderer alpha:true + clearColor alpha:0 + material transparent:true
 * 3. 默认颜色从 #FF79C6（高饱和品红，违反纯硬色禁令）改为 #4A6FA5（靛青主色）
 * 4. prefers-reduced-motion 时降级：仅渲染一帧静态画面，不启动 rAF 动画循环
 * 5. 完整 TypeScript 类型标注，禁止 any
 *
 * 架构说明（拆分自原单文件 695 行，主文件现仅负责组件声明与 JSX 渲染）：
 * - shaders.ts：GLSL 顶点 + 片段着色器源码
 * - types.ts：FlowLayoutProps 接口 + RGB + hexToRGB 工具函数
 * - useFlowLayoutEngine.ts：Three.js 引擎 Hook（初始化/动画/交互/DPR 自适应/清理）
 *
 * 设计规范引用：
 * - 2.2 纯硬色禁令：默认色使用经灰度调和的靛青
 * - 2.3 不透明度运用：alpha 通道实现透明叠加
 * - 6.1 极致丝滑：GPU 加速渲染
 * - 6.5 无障碍动效：尊重 prefers-reduced-motion
 */
const FlowLayout: FC<FlowLayoutProps> = ({ className, style, ...engineProps }) => {
  const mountRef = useFlowLayoutEngine(engineProps);
  return (
    <div
      ref={mountRef}
      className={`flow-layout-container ${className || ''}`.trim()}
      style={style}
    />
  );
};

export { FlowLayout };
export default FlowLayout;
