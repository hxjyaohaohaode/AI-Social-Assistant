import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import { VERT, FRAG } from './shaders';
import { hexToRGB, type FlowLayoutProps } from './types';

/**
 * FlowLayout Three.js 引擎 Hook
 *
 * 负责：renderer/scene/camera/geometry/material 初始化、uniforms 实时同步、
 * rAF 动画循环、鼠标交互、尺寸自适应、可见性暂停、DPR 动态降级、
 * prefers-reduced-motion 降级、完整 cleanup。
 *
 * 设计规范：6.1 极致丝滑（GPU 加速）、6.5 无障碍动效（降级为静态画面）
 */

/** 创建并配置 WebGL renderer，挂载 canvas 到容器 */
function initRenderer(mount: HTMLDivElement, dprOverride?: number) {
  const renderer = new THREE.WebGLRenderer({
    antialias: false, alpha: true, depth: false, stencil: false,
    powerPreference: 'high-performance', premultipliedAlpha: false,
    preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false,
    logarithmicDepthBuffer: false,
  });
  const baseDpr = Math.min(dprOverride ?? window.devicePixelRatio ?? 1, 2);
  renderer.setPixelRatio(baseDpr);
  renderer.shadowMap.enabled = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  mount.appendChild(canvas);
  return { renderer, canvas, baseDpr };
}

/** 创建场景、正交相机、覆盖全屏的三角形几何体 */
function initSceneGeometry() {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  return { scene, camera, geometry };
}

/** 根据 props 构造 uniforms 对象（uColor 初始为白色，由同步 effect 覆盖） */
function buildUniforms(p: Required<Omit<FlowLayoutProps, 'className' | 'style' | 'dpr'>>, hasFaded: boolean) {
  return {
    iTime: { value: 0 }, iResolution: { value: new THREE.Vector3(1, 1, 1) },
    iMouse: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWispDensity: { value: p.wispDensity }, uTiltScale: { value: p.mouseTiltStrength },
    uFlowTime: { value: 0 }, uFogTime: { value: 0 },
    uBeamXFrac: { value: p.horizontalBeamOffset }, uBeamYFrac: { value: p.verticalBeamOffset },
    uFlowSpeed: { value: p.flowSpeed }, uVLenFactor: { value: p.verticalSizing },
    uHLenFactor: { value: p.horizontalSizing }, uFogIntensity: { value: p.fogIntensity },
    uFogScale: { value: p.fogScale }, uWSpeed: { value: p.wispSpeed },
    uWIntensity: { value: p.wispIntensity }, uFlowStrength: { value: p.flowStrength },
    uDecay: { value: p.decay }, uFalloffStart: { value: p.falloffStart },
    uFogFallSpeed: { value: p.fogFallSpeed }, uColor: { value: new THREE.Vector3(1, 1, 1) },
    uFade: { value: hasFaded ? 1 : 0 },
  } as Record<string, THREE.IUniform>;
}

/**
 * FlowLayout 引擎 Hook：管理 Three.js 生命周期与动画循环。
 *
 * 仅依赖 dpr 重新初始化引擎；其余 props 变化由内部同步 effect 实时写入 uniforms，
 * 无需重建 renderer/scene，保证丝滑无闪烁。
 */
export function useFlowLayoutEngine({
  dpr,
  wispDensity = 1,
  mouseSmoothTime = 0.0,
  mouseTiltStrength = 0.01,
  horizontalBeamOffset = 0.1,
  verticalBeamOffset = 0.0,
  flowSpeed = 0.35,
  verticalSizing = 2.0,
  horizontalSizing = 0.5,
  fogIntensity = 0.45,
  fogScale = 0.3,
  wispSpeed = 15.0,
  wispIntensity = 5.0,
  flowStrength = 0.25,
  decay = 1.1,
  falloffStart = 1.2,
  fogFallSpeed = 0.6,
  color = '#4A6FA5',
}: FlowLayoutProps): RefObject<HTMLDivElement> {
  const mountRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const uniformsRef = useRef<Record<string, THREE.IUniform> | null>(null);
  const hasFadedRef = useRef(false);
  const rectRef = useRef<DOMRect | null>(null);
  const baseDprRef = useRef(1);
  const currentDprRef = useRef(1);
  const lastSizeRef = useRef({ width: 0, height: 0, dpr: 0 });
  const fpsSamplesRef = useRef<number[]>([]);
  const lastFpsCheckRef = useRef(0);
  const emaDtRef = useRef(16.7);
  const pausedRef = useRef(false);
  const inViewRef = useRef(true);

  // 主 effect：引擎初始化 + 动画循环 + cleanup。仅 dpr 变化时重建。
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const { renderer, canvas, baseDpr } = initRenderer(mount, dpr);
    rendererRef.current = renderer;
    baseDprRef.current = baseDpr;
    currentDprRef.current = baseDpr;

    const { scene, camera, geometry } = initSceneGeometry();
    const uniforms = buildUniforms(
      { wispDensity, mouseSmoothTime, mouseTiltStrength, horizontalBeamOffset, verticalBeamOffset,
        flowSpeed, verticalSizing, horizontalSizing, fogIntensity, fogScale, wispSpeed,
        wispIntensity, flowStrength, decay, falloffStart, fogFallSpeed, color },
      hasFadedRef.current,
    );
    uniformsRef.current = uniforms;

    const material = new THREE.RawShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);

    const clock = new THREE.Clock();
    let prevTime = 0;
    let fade = hasFadedRef.current ? 1 : 0;
    const mouseTarget = new THREE.Vector2(0, 0);
    const mouseSmooth = new THREE.Vector2(0, 0);

    const setSizeNow = () => {
      const w = mount.clientWidth || 1, h = mount.clientHeight || 1, pr = currentDprRef.current;
      const last = lastSizeRef.current;
      if (Math.abs(w - last.width) <= 0.5 && Math.abs(h - last.height) <= 0.5 && Math.abs(pr - last.dpr) <= 0.01) return;
      lastSizeRef.current = { width: w, height: h, dpr: pr };
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h, false);
      (uniforms.iResolution.value as THREE.Vector3).set(w * pr, h * pr, pr);
      rectRef.current = canvas.getBoundingClientRect();
      if (!pausedRef.current) renderer.render(scene, camera);
    };

    let resizeRaf = 0;
    const scheduleResize = () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(setSizeNow);
    };
    setSizeNow();

    const ro = new ResizeObserver(scheduleResize);
    ro.observe(mount);
    const io = new IntersectionObserver(
      (entries) => { inViewRef.current = entries[0]?.isIntersecting ?? true; },
      { root: null, threshold: 0 },
    );
    io.observe(mount);
    const onVis = () => { pausedRef.current = document.hidden; };
    document.addEventListener('visibilitychange', onVis, { passive: true });

    const updateMouse = (clientX: number, clientY: number) => {
      const rect = rectRef.current;
      if (!rect) return;
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const ratio = currentDprRef.current;
      const hb = rect.height * ratio;
      mouseTarget.set(x * ratio, hb - y * ratio);
    };
    const onMove = (ev: PointerEvent) => updateMouse(ev.clientX, ev.clientY);
    const onLeave = () => mouseTarget.set(0, 0);
    canvas.addEventListener('pointermove', onMove, { passive: true });
    canvas.addEventListener('pointerdown', onMove, { passive: true });
    canvas.addEventListener('pointerenter', onMove, { passive: true });
    canvas.addEventListener('pointerleave', onLeave, { passive: true });

    const onCtxLost = (e: Event) => { e.preventDefault(); pausedRef.current = true; };
    const onCtxRestored = () => { pausedRef.current = false; scheduleResize(); };
    canvas.addEventListener('webglcontextlost', onCtxLost, false);
    canvas.addEventListener('webglcontextrestored', onCtxRestored, false);

    let raf = 0;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const dprFloor = 0.6;
    const lowerThresh = 50;
    const upperThresh = 58;
    let lastDprChange = 0;
    const dprChangeCooldown = 2000;

    const adjustDprIfNeeded = (now: number) => {
      if (now - lastFpsCheckRef.current < 750) return;
      const samples = fpsSamplesRef.current;
      if (samples.length === 0) { lastFpsCheckRef.current = now; return; }
      const avgFps = samples.reduce((a, b) => a + b, 0) / samples.length;
      const base = baseDprRef.current;
      let next = currentDprRef.current;
      if (avgFps < lowerThresh) next = clamp(currentDprRef.current * 0.85, dprFloor, base);
      else if (avgFps > upperThresh && currentDprRef.current < base) next = clamp(currentDprRef.current * 1.1, dprFloor, base);
      if (Math.abs(next - currentDprRef.current) > 0.01 && now - lastDprChange > dprChangeCooldown) {
        currentDprRef.current = next; lastDprChange = now; setSizeNow();
      }
      fpsSamplesRef.current = []; lastFpsCheckRef.current = now;
    };

    const animate = () => {
      raf = requestAnimationFrame(animate);
      if (pausedRef.current || !inViewRef.current) return;
      const t = clock.getElapsedTime();
      const dt = Math.max(0, t - prevTime);
      prevTime = t;
      const dtMs = dt * 1000;
      emaDtRef.current = emaDtRef.current * 0.9 + dtMs * 0.1;
      const instFps = 1000 / Math.max(1, emaDtRef.current);
      fpsSamplesRef.current.push(instFps);
      (uniforms.iTime.value as number) = t;
      const cdt = Math.min(0.033, Math.max(0.001, dt));
      (uniforms.uFlowTime.value as number) += cdt;
      (uniforms.uFogTime.value as number) += cdt;
      if (!hasFadedRef.current) {
        const fadeDur = 1.0;
        fade = Math.min(1, fade + cdt / fadeDur);
        uniforms.uFade.value = fade;
        if (fade >= 1) hasFadedRef.current = true;
      }
      const tau = Math.max(1e-3, mouseSmoothTime);
      const alpha = 1 - Math.exp(-cdt / tau);
      mouseSmooth.lerp(mouseTarget, alpha);
      (uniforms.iMouse.value as THREE.Vector4).set(mouseSmooth.x, mouseSmooth.y, 0, 0);
      renderer.render(scene, camera);
      adjustDprIfNeeded(performance.now());
    };

    if (prefersReducedMotion) {
      uniforms.uFade.value = 1;
      hasFadedRef.current = true;
      (uniforms.iTime.value as number) = 0;
      (uniforms.uFlowTime.value as number) = 0;
      (uniforms.uFogTime.value as number) = 0;
      renderer.render(scene, camera);
    } else {
      lastFpsCheckRef.current = performance.now();
      animate();
    }

    return () => {
      cancelAnimationFrame(raf);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onMove);
      canvas.removeEventListener('pointerenter', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('webglcontextlost', onCtxLost);
      canvas.removeEventListener('webglcontextrestored', onCtxRestored);
      geometry.dispose(); material.dispose();
      renderer.dispose(); renderer.forceContextLoss();
      if (mount.contains(canvas)) mount.removeChild(canvas);
    };
    // 主 effect 仅依赖 dpr，其余 prop 变化由下方同步 effect 处理
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dpr]);

  // uniforms 同步 effect：props 变化时实时写入 uniforms，无需重建引擎
  useEffect(() => {
    const uniforms = uniformsRef.current;
    if (!uniforms) return;
    uniforms.uWispDensity.value = wispDensity;
    uniforms.uTiltScale.value = mouseTiltStrength;
    uniforms.uBeamXFrac.value = horizontalBeamOffset;
    uniforms.uBeamYFrac.value = verticalBeamOffset;
    uniforms.uFlowSpeed.value = flowSpeed;
    uniforms.uVLenFactor.value = verticalSizing;
    uniforms.uHLenFactor.value = horizontalSizing;
    uniforms.uFogIntensity.value = fogIntensity;
    uniforms.uFogScale.value = fogScale;
    uniforms.uWSpeed.value = wispSpeed;
    uniforms.uWIntensity.value = wispIntensity;
    uniforms.uFlowStrength.value = flowStrength;
    uniforms.uDecay.value = decay;
    uniforms.uFalloffStart.value = falloffStart;
    uniforms.uFogFallSpeed.value = fogFallSpeed;
    const { r, g, b } = hexToRGB(color || '#4A6FA5');
    (uniforms.uColor.value as THREE.Vector3).set(r, g, b);
  }, [wispDensity, mouseTiltStrength, horizontalBeamOffset, verticalBeamOffset,
    flowSpeed, verticalSizing, horizontalSizing, fogIntensity, fogScale,
    wispSpeed, wispIntensity, flowStrength, decay, falloffStart, fogFallSpeed, color]);

  return mountRef;
}
