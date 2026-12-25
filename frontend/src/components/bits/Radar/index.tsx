import { useEffect, useRef, useState } from 'react';
import { Renderer, Program, Mesh, Triangle } from 'ogl';
import './Radar.less';

/**
 * Radar —— WebGL 雷达扫描背景（源文档 39 TS 化 + 降级策略）
 *
 * 与源码的差异（按浅色宪法与降级要求定制）：
 * 1. 默认 color '#4A6FA5'（主色）、brightness 0.7、enableMouseInteraction false。
 * 2. backgroundColor 默认 '#000000'：配合 alpha 通道合成即为透明背景
 *    （shader 输出 alpha = clamp(length(col))，暗区自然透出浅色页面底色）。
 * 3. dpr 上限 1.5（移动端高分屏降采样，兼顾性能与功耗）。
 * 4. 双降级：
 *    a. 移动端（粗指针）默认不初始化 WebGL，直接渲染静态 SVG 圆环
 *       （mobileFallback=true 时；显式传 false 可强制 WebGL）。
 *    b. WebGL 上下文创建失败（不支持/被禁用/测试环境）→ 运行时降级为同一 SVG。
 * 5. 资源治理：webglcontextlost 停止渲染循环；visibilitychange 隐藏暂停/
 *    可见恢复；卸载时移除全部监听、销毁 GL 上下文（WEBGL_lose_context）。
 */

export interface RadarProps {
  /** 整体动画速度倍率，默认 1.0 */
  speed?: number;
  /** 图案缩放级别，默认 0.5 */
  scale?: number;
  /** 同心环数量，默认 10 */
  ringCount?: number;
  /** 辐条数量，默认 10 */
  spokeCount?: number;
  /** 环线粗细，默认 0.05 */
  ringThickness?: number;
  /** 辐条粗细，默认 0.01 */
  spokeThickness?: number;
  /** 扫描束旋转速度，默认 1.0 */
  sweepSpeed?: number;
  /** 扫描拖尾宽度（越大越细），默认 2.0 */
  sweepWidth?: number;
  /** 扫描束数量，默认 1.0 */
  sweepLobes?: number;
  /** 雷达主色（HEX），默认 '#4A6FA5' */
  color?: string;
  /**
   * 背景色（HEX），默认 '#000000'。
   * 配合 alpha 合成即视觉透明：暗区 alpha→0，透出页面浅色底。
   */
  backgroundColor?: string;
  /** 边缘衰减强度，默认 2.0 */
  falloff?: number;
  /** 整体亮度倍率，默认 0.7（浅色背景下克制发光） */
  brightness?: number;
  /** 是否启用鼠标视差（中心偏移），默认 false */
  enableMouseInteraction?: boolean;
  /** 鼠标视差强度，默认 0.1 */
  mouseInfluence?: number;
  /** 移动端（粗指针）降级为静态 SVG，默认 true */
  mobileFallback?: boolean;
  /** 附加类名 */
  className?: string;
}

/** dpr 上限：高分屏降采样（性能与功耗折中） */
const MAX_DPR = 1.5;

const isCoarsePointer = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

const hexToVec3 = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
};

const vertexShader = `
attribute vec2 uv;
attribute vec2 position;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 0, 1);
}
`;

const fragmentShader = `
precision highp float;

uniform float uTime;
uniform vec3 uResolution;
uniform float uSpeed;
uniform float uScale;
uniform float uRingCount;
uniform float uSpokeCount;
uniform float uRingThickness;
uniform float uSpokeThickness;
uniform float uSweepSpeed;
uniform float uSweepWidth;
uniform float uSweepLobes;
uniform vec3 uColor;
uniform vec3 uBgColor;
uniform float uFalloff;
uniform float uBrightness;
uniform vec2 uMouse;
uniform float uMouseInfluence;
uniform float uEnableMouse;

#define TAU 6.28318530718
#define PI 3.14159265359

void main() {
  vec2 st = gl_FragCoord.xy / uResolution.xy;
  st = st * 2.0 - 1.0;
  st.x *= uResolution.x / uResolution.y;

  if (uEnableMouse > 0.5) {
    vec2 mShift = (uMouse * 2.0 - 1.0);
    mShift.x *= uResolution.x / uResolution.y;
    st -= mShift * uMouseInfluence;
  }

  st *= uScale;

  float dist = length(st);
  float theta = atan(st.y, st.x);
  float t = uTime * uSpeed;

  float ringPhase = dist * uRingCount - t;
  float ringDist = abs(fract(ringPhase) - 0.5);
  float ringGlow = 1.0 - smoothstep(0.0, uRingThickness, ringDist);

  float spokeAngle = abs(fract(theta * uSpokeCount / TAU + 0.5) - 0.5) * TAU / uSpokeCount;
  float arcDist = spokeAngle * dist;
  float spokeGlow = (1.0 - smoothstep(0.0, uSpokeThickness, arcDist)) * smoothstep(0.0, 0.1, dist);

  float sweepPhase = t * uSweepSpeed;
  float sweepBeam = pow(max(0.5 * sin(uSweepLobes * theta + sweepPhase) + 0.5, 0.0), uSweepWidth);

  float fade = smoothstep(1.05, 0.85, dist) * pow(max(1.0 - dist, 0.0), uFalloff);

  float intensity = max((ringGlow + spokeGlow + sweepBeam) * fade * uBrightness, 0.0);
  vec3 col = uColor * intensity + uBgColor;

  float alpha = clamp(length(col), 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
}
`;

/** 静态 SVG 圆环降级视图（移动端 / WebGL 不可用） */
const RadarSvgFallback = ({
  ringCount,
  spokeCount,
  color,
  brightness,
}: {
  ringCount: number;
  spokeCount: number;
  color: string;
  brightness: number;
}) => {
  const rings = Array.from({ length: Math.max(1, Math.round(ringCount)) }, (_, i) => {
    const radius = (46 * (i + 1)) / Math.max(1, Math.round(ringCount));
    return (
      <circle
        key={`ring-${i}`}
        cx="50"
        cy="50"
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth={i === Math.round(ringCount) - 1 ? 0.8 : 0.4}
        opacity={String((0.5 + (i / Math.max(1, ringCount)) * 0.5) * brightness)}
      />
    );
  });
  const spokes = Array.from({ length: Math.max(1, Math.round(spokeCount)) }, (_, i) => {
    const angle = (2 * Math.PI * i) / Math.max(1, Math.round(spokeCount));
    const x = 50 + 46 * Math.cos(angle);
    const y = 50 + 46 * Math.sin(angle);
    return (
      <line
        key={`spoke-${i}`}
        x1="50"
        y1="50"
        x2={x}
        y2={y}
        stroke={color}
        strokeWidth={0.3}
        opacity={String(0.4 * brightness)}
      />
    );
  });
  return (
    <svg
      className="bits-radar__fallback"
      viewBox="0 0 100 100"
      role="img"
      aria-label="静态雷达图案"
    >
      {rings}
      {spokes}
      <circle cx="50" cy="50" r="1.5" fill={color} opacity={String(brightness)} />
    </svg>
  );
};

const Radar = ({
  speed = 1.0,
  scale = 0.5,
  ringCount = 10.0,
  spokeCount = 10.0,
  ringThickness = 0.05,
  spokeThickness = 0.01,
  sweepSpeed = 1.0,
  sweepWidth = 2.0,
  sweepLobes = 1.0,
  color = '#4A6FA5',
  backgroundColor = '#000000',
  falloff = 2.0,
  brightness = 0.7,
  enableMouseInteraction = false,
  mouseInfluence = 0.1,
  mobileFallback = true,
  className = '',
}: RadarProps) => {
  // 初始降级判定：移动端默认直出静态 SVG（不初始化 WebGL）
  const [useFallback, setUseFallback] = useState<boolean>(
    () => mobileFallback && isCoarsePointer(),
  );
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (useFallback) return;
    const container = containerRef.current;
    if (!container) return;

    let renderer: Renderer;
    try {
      renderer = new Renderer({
        alpha: true,
        premultipliedAlpha: false,
        dpr: Math.min(window.devicePixelRatio || 1, MAX_DPR),
      });
    } catch {
      // WebGL 不可用（不支持 / 被禁用 / 无头测试环境）→ 静态 SVG 降级
      setUseFallback(true);
      return;
    }

    const gl = renderer.gl;
    gl.clearColor(0, 0, 0, 0);

    let program: Program;
    let currentMouse: [number, number] = [0.5, 0.5];
    let targetMouse: [number, number] = [0.5, 0.5];

    const handleMouseMove = (e: MouseEvent): void => {
      const rect = gl.canvas.getBoundingClientRect();
      targetMouse = [
        (e.clientX - rect.left) / rect.width,
        1.0 - (e.clientY - rect.top) / rect.height,
      ];
    };

    const handleMouseLeave = (): void => {
      targetMouse = [0.5, 0.5];
    };

    const resize = (): void => {
      renderer.setSize(container.offsetWidth, container.offsetHeight);
      if (program) {
        program.uniforms.uResolution.value = [
          gl.canvas.width,
          gl.canvas.height,
          gl.canvas.width / gl.canvas.height,
        ];
      }
    };

    const geometry = new Triangle(gl);
    program = new Program(gl, {
      vertex: vertexShader,
      fragment: fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uResolution: {
          value: [gl.canvas.width, gl.canvas.height, gl.canvas.width / gl.canvas.height],
        },
        uSpeed: { value: speed },
        uScale: { value: scale },
        uRingCount: { value: ringCount },
        uSpokeCount: { value: spokeCount },
        uRingThickness: { value: ringThickness },
        uSpokeThickness: { value: spokeThickness },
        uSweepSpeed: { value: sweepSpeed },
        uSweepWidth: { value: sweepWidth },
        uSweepLobes: { value: sweepLobes },
        uColor: { value: hexToVec3(color) },
        uBgColor: { value: hexToVec3(backgroundColor) },
        uFalloff: { value: falloff },
        uBrightness: { value: brightness },
        uMouse: { value: new Float32Array([0.5, 0.5]) },
        uMouseInfluence: { value: mouseInfluence },
        uEnableMouse: { value: enableMouseInteraction ? 1 : 0 },
      },
    });

    const mesh = new Mesh(gl, { geometry, program });
    container.appendChild(gl.canvas);

    if (enableMouseInteraction) {
      gl.canvas.addEventListener('mousemove', handleMouseMove);
      gl.canvas.addEventListener('mouseleave', handleMouseLeave);
    }
    window.addEventListener('resize', resize);
    resize();

    let animationFrameId = 0;
    let running = false;

    const update = (time: number): void => {
      animationFrameId = requestAnimationFrame(update);
      program.uniforms.uTime.value = time * 0.001;

      if (enableMouseInteraction) {
        currentMouse[0] += 0.05 * (targetMouse[0] - currentMouse[0]);
        currentMouse[1] += 0.05 * (targetMouse[1] - currentMouse[1]);
        program.uniforms.uMouse.value[0] = currentMouse[0];
        program.uniforms.uMouse.value[1] = currentMouse[1];
      } else {
        program.uniforms.uMouse.value[0] = 0.5;
        program.uniforms.uMouse.value[1] = 0.5;
      }

      renderer.render({ scene: mesh });
    };

    const startLoop = (): void => {
      if (running) return;
      running = true;
      animationFrameId = requestAnimationFrame(update);
    };

    const stopLoop = (): void => {
      running = false;
      cancelAnimationFrame(animationFrameId);
    };

    // 页面隐藏暂停渲染（省电），可见后恢复
    const handleVisibilityChange = (): void => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    // 上下文丢失：阻止默认重置并停止渲染循环（避免对 dead context 持续 draw）
    const handleContextLost = (e: Event): void => {
      e.preventDefault();
      stopLoop();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    gl.canvas.addEventListener('webglcontextlost', handleContextLost);
    startLoop();

    return () => {
      stopLoop();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      gl.canvas.removeEventListener('webglcontextlost', handleContextLost);
      if (enableMouseInteraction) {
        gl.canvas.removeEventListener('mousemove', handleMouseMove);
        gl.canvas.removeEventListener('mouseleave', handleMouseLeave);
      }
      if (gl.canvas.parentNode === container) {
        container.removeChild(gl.canvas);
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [
    speed,
    scale,
    ringCount,
    spokeCount,
    ringThickness,
    spokeThickness,
    sweepSpeed,
    sweepWidth,
    sweepLobes,
    color,
    backgroundColor,
    falloff,
    brightness,
    enableMouseInteraction,
    mouseInfluence,
    useFallback,
  ]);

  if (useFallback) {
    return (
      <div className={`bits-radar ${className}`}>
        <RadarSvgFallback
          ringCount={ringCount}
          spokeCount={spokeCount}
          color={color}
          brightness={brightness}
        />
      </div>
    );
  }

  return <div ref={containerRef} className={`bits-radar ${className}`} />;
};

export { Radar };
export default Radar;
