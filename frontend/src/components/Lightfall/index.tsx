/**
 * Lightfall —— 浅色流星光点背景组件
 *
 * 改造自 React Bits Lightfall 组件（原始为深色背景）。
 * 依据《界面设计规范.md》进行浅色主题改造：
 * 1. 背景透明：修改片元着色器使空区域 alpha=0，仅光点可见（见 shaders.ts）。
 * 2. 色彩调和：默认使用靛青/柔金/淡蓝灰色点，不透明度 15-25%（幽灵层）。
 * 3. 可访问性：通过 paused 属性支持 prefers-reduced-motion 降级为静态画面。
 * 4. 鼠标交互：光点随光标移动产生柔和亮度响应（无画面扭曲）。
 */
import { useEffect, useRef, type CSSProperties } from 'react';
import { Renderer, Program, Mesh, Triangle } from 'ogl';
import { vertex, fragment, hexToRGB, prepColors } from './shaders';
import './index.less';

/** Lightfall 组件属性 */
export interface LightfallProps {
  className?: string;
  dpr?: number;
  paused?: boolean;
  colors?: string[];
  backgroundColor?: string;
  speed?: number;
  streakCount?: number;
  streakWidth?: number;
  streakLength?: number;
  glow?: number;
  density?: number;
  twinkle?: number;
  zoom?: number;
  backgroundGlow?: number;
  opacity?: number;
  mouseInteraction?: boolean;
  mouseStrength?: number;
  mouseRadius?: number;
  mouseDampening?: number;
  mixBlendMode?: CSSProperties['mixBlendMode'];
}

/** 类型化 uniform 值容器 */
interface UniformValue<T = number | number[]> {
  value: T;
}

interface LightfallUniforms {
  iResolution: UniformValue<number[]>;
  iMouse: UniformValue<number[]>;
  iTime: UniformValue<number>;
  uColor0: UniformValue<number[]>;
  uColor1: UniformValue<number[]>;
  uColor2: UniformValue<number[]>;
  uColor3: UniformValue<number[]>;
  uColor4: UniformValue<number[]>;
  uColor5: UniformValue<number[]>;
  uColor6: UniformValue<number[]>;
  uColor7: UniformValue<number[]>;
  uColorCount: UniformValue<number>;
  uBgColor: UniformValue<number[]>;
  uMouseColor: UniformValue<number[]>;
  uSpeed: UniformValue<number>;
  uStreakCount: UniformValue<number>;
  uStreakWidth: UniformValue<number>;
  uStreakLength: UniformValue<number>;
  uGlow: UniformValue<number>;
  uDensity: UniformValue<number>;
  uTwinkle: UniformValue<number>;
  uZoom: UniformValue<number>;
  uBgGlow: UniformValue<number>;
  uOpacity: UniformValue<number>;
  uMouseEnabled: UniformValue<number>;
  uMouseStrength: UniformValue<number>;
  uMouseRadius: UniformValue<number>;
}

const Lightfall = ({
  className,
  dpr,
  paused = false,
  colors,
  backgroundColor = '#4A6FA5',
  speed = 0.3,
  streakCount = 3,
  streakWidth = 1,
  streakLength = 1,
  glow = 0.55,
  density = 0.5,
  twinkle = 0.8,
  zoom = 3,
  backgroundGlow = 0.03,
  opacity = 0.22,
  mouseInteraction = true,
  mouseStrength = 0.3,
  mouseRadius = 0.8,
  mouseDampening = 0.15,
  mixBlendMode,
}: LightfallProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const programRef = useRef<Program | null>(null);
  const meshRef = useRef<Mesh | null>(null);
  const geometryRef = useRef<Triangle | null>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const mouseTargetRef = useRef<[number, number]>([0, 0]);
  const lastTimeRef = useRef<number>(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // 防御性初始化：WebGL 不可用时静默降级（不影响登录页基础功能）
    let renderer: Renderer;
    try {
      renderer = new Renderer({
        dpr: dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1),
        alpha: true,
        antialias: true,
      });
    } catch (e) {
      console.error('Lightfall: WebGL 初始化失败，降级为无光点背景', e);
      return;
    }
    rendererRef.current = renderer;
    const gl = renderer.gl;
    const canvas = gl.canvas;

    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const { arr, count, avg } = prepColors(colors);

    const uniforms: LightfallUniforms = {
      iResolution: { value: [gl.drawingBufferWidth, gl.drawingBufferHeight, 1] },
      iMouse: { value: [0, 0] },
      iTime: { value: 0 },
      uColor0: { value: arr[0] },
      uColor1: { value: arr[1] },
      uColor2: { value: arr[2] },
      uColor3: { value: arr[3] },
      uColor4: { value: arr[4] },
      uColor5: { value: arr[5] },
      uColor6: { value: arr[6] },
      uColor7: { value: arr[7] },
      uColorCount: { value: count },
      uBgColor: { value: hexToRGB(backgroundColor) },
      uMouseColor: { value: avg },
      uSpeed: { value: speed },
      uStreakCount: { value: Math.max(1, Math.min(16, Math.round(streakCount))) },
      uStreakWidth: { value: streakWidth },
      uStreakLength: { value: streakLength },
      uGlow: { value: glow },
      uDensity: { value: density },
      uTwinkle: { value: twinkle },
      uZoom: { value: zoom },
      uBgGlow: { value: backgroundGlow },
      uOpacity: { value: opacity },
      uMouseEnabled: { value: mouseInteraction ? 1 : 0 },
      uMouseStrength: { value: mouseStrength },
      uMouseRadius: { value: mouseRadius },
    };

    const program = new Program(gl, { vertex, fragment, uniforms });
    programRef.current = program;

    const geometry = new Triangle(gl);
    geometryRef.current = geometry;
    const mesh = new Mesh(gl, { geometry, program });
    meshRef.current = mesh;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      renderer.setSize(rect.width, rect.height);
      uniforms.iResolution.value = [gl.drawingBufferWidth, gl.drawingBufferHeight, 1];
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const scale = renderer.dpr || 1;
      const x = (e.clientX - rect.left) * scale;
      const y = (rect.height - (e.clientY - rect.top)) * scale;
      mouseTargetRef.current = [x, y];
      if (mouseDampening <= 0) {
        uniforms.iMouse.value = [x, y];
      }
    };
    if (mouseInteraction) {
      canvas.addEventListener('pointermove', onPointerMove);
    }

    const loop = (t: number) => {
      rafRef.current = requestAnimationFrame(loop);
      uniforms.iTime.value = t * 0.001;
      if (mouseDampening > 0) {
        if (!lastTimeRef.current) lastTimeRef.current = t;
        const dt = (t - lastTimeRef.current) / 1000;
        lastTimeRef.current = t;
        const tau = Math.max(1e-4, mouseDampening);
        let factor = 1 - Math.exp(-dt / tau);
        if (factor > 1) factor = 1;
        const target = mouseTargetRef.current;
        const cur = uniforms.iMouse.value;
        cur[0] += (target[0] - cur[0]) * factor;
        cur[1] += (target[1] - cur[1]) * factor;
      } else {
        lastTimeRef.current = t;
      }
      if (!paused && programRef.current && meshRef.current) {
        try {
          renderer.render({ scene: meshRef.current });
        } catch (e) {
          console.error(e);
        }
      }
    };
    rafRef.current = requestAnimationFrame(loop);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (mouseInteraction) canvas.removeEventListener('pointermove', onPointerMove);
      ro.disconnect();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
      // 仅调用类型定义中存在的方法（ogl 类型未暴露 mesh.remove / renderer.destroy）
      programRef.current?.remove();
      geometryRef.current?.remove();
      programRef.current = null;
      geometryRef.current = null;
      meshRef.current = null;
      rendererRef.current = null;
    };
  }, [
    dpr, paused, colors, backgroundColor, speed, streakCount, streakWidth,
    streakLength, glow, density, twinkle, zoom, backgroundGlow, opacity,
    mouseInteraction, mouseStrength, mouseRadius, mouseDampening,
  ]);

  const containerStyle: CSSProperties = {
    ...(mixBlendMode && { mixBlendMode }),
  };

  return (
    <div
      ref={containerRef}
      className={`lightfall-container ${className ?? ''}`}
      style={containerStyle}
    />
  );
};

export default Lightfall;
