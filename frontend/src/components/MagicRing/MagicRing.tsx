import type { FC, CSSProperties } from 'react';
import { useMagicRingEngine } from './useMagicRingEngine';
import type { MagicRingProps } from './types';
import './MagicRing.css';

/**
 * MagicRing -- Three.js 着色器光环装饰
 *
 * 移植自 React Bits MagicRings 组件。
 *
 * 设计要点：
 * 1. 使用 Three.js ShaderMaterial 绘制多层同心动态光环，着色器实现
 *    衰减、淡入淡出、噪声、旋转等效果，GPU 加速 60fps。
 * 2. 浅色主题适配：默认色使用主色靛青(#4A6FA5)与柔和紫(#7C6FB0)，
 *    禁止原组件的纯硬色品红/青色（AI 味渐变禁令）。
 * 3. 装饰场景：通过 opacity prop 控制整体不透明度，低值(0.2)用于背景装饰。
 * 4. 可访问性：prefers-reduced-motion 时停止 RAF 渲染循环，节省 GPU 资源。
 * 5. WebGL 降级：不支持 WebGL2 时静默返回空 div，不抛错。
 *
 * 架构说明（拆分自原单文件 374 行）：
 * - shaders.ts：GLSL 顶点 + 片段着色器源码
 * - types.ts：MagicRingProps / RingUniforms / PropsRef 类型
 * - useMagicRingEngine.ts：Three.js 引擎 Hook（初始化/动画/交互/清理）
 */
const MagicRing: FC<MagicRingProps> = ({
  className = '',
  blur = 0,
  style,
  ...engineProps
}) => {
  const mountRef = useMagicRingEngine(engineProps);
  const containerStyle: CSSProperties = {
    ...(blur > 0 ? { filter: `blur(${blur}px)` } : {}),
    ...style,
  };

  return (
    <div
      ref={mountRef}
      className={`magic-ring - container ${className}`}
      style={containerStyle}
    />
  );
};

export { MagicRing };
export default MagicRing;
