import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import * as THREE from 'three';
import { VERT, FRAG } from './shaders';
import type { MagicRingProps, PropsRef, RingUniforms } from './types';

/**
 * MagicRing Three.js 引擎 Hook
 *
 * 负责：renderer/scene/camera/material 初始化、uniforms 实时同步、
 * rAF 动画循环、鼠标交互、尺寸自适应、
 * prefers-reduced-motion 降级、WebGL2 检测、完整 cleanup。
 *
 * 设计规范：6.1 极致丝滑（GPU 加速）、6.5 无障碍动效（降级）
 */
export function useMagicRingEngine({
  color = '#4A6FA5', colorTwo = '#7C6FB0', speed = 1, ringCount = 6,
  attenuation = 10, lineThickness = 2, baseRadius = 0.35, radiusStep = 0.1,
  scaleRate = 0.1, opacity = 1, noiseAmount = 0.1, rotation = 0,
  ringGap = 1.5, fadeIn = 0.7, fadeOut = 0.5, followMouse = false,
  mouseInfluence = 0.2, hoverScale = 1.2, parallax = 0.05, clickBurst = false,
}: Omit<MagicRingProps, 'className' | 'style' | 'blur'>): RefObject<HTMLDivElement> {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef<PropsRef | null>(null);
  const mouseRef = useRef<[number, number]>([0, 0]);
  const smoothMouseRef = useRef<[number, number]>([0, 0]);
  const hoverAmountRef = useRef<number>(0);
  const isHoveredRef = useRef<boolean>(false);
  const burstRef = useRef<number>(0);

  propsRef.current = {
    color, colorTwo, speed, ringCount, attenuation, lineThickness,
    baseRadius, radiusStep, scaleRate, opacity, noiseAmount,
    rotation, ringGap, fadeIn, fadeOut, followMouse, mouseInfluence,
    hoverScale, parallax, clickBurst,
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // 检测 prefers-reduced-motion：若开启则不初始化 WebGL
    const reduceMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduceMotionMQ.matches) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch { return; }
    // 不支持 WebGL2 时静默降级，不抛错
    if (!renderer.capabilities.isWebGL2) { renderer.dispose(); return; }

    renderer.setClearColor(0x000000, 0);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);
    camera.position.z = 1;

    const uniforms: RingUniforms = {
      uTime: { value: 0 }, uAttenuation: { value: 0 },
      uResolution: { value: new THREE.Vector2() },
      uColor: { value: new THREE.Color() }, uColorTwo: { value: new THREE.Color() },
      uLineThickness: { value: 0 }, uBaseRadius: { value: 0 },
      uRadiusStep: { value: 0 }, uScaleRate: { value: 0 },
      uRingCount: { value: 0 }, uOpacity: { value: 1 },
      uNoiseAmount: { value: 0 }, uRotation: { value: 0 },
      uRingGap: { value: 1.6 }, uFadeIn: { value: 0.5 }, uFadeOut: { value: 0.75 },
      uMouse: { value: new THREE.Vector2() }, uMouseInfluence: { value: 0 },
      uHoverAmount: { value: 0 }, uHoverScale: { value: 1 },
      uParallax: { value: 0 }, uBurst: { value: 0 },
    };

    const material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    scene.add(quad);

    // 尺寸自适应：监听 window resize 与容器 ResizeObserver
    const resize = () => {
      const w = mount.clientWidth, h = mount.clientHeight;
      const dpr = Math.min(window.devicePixelRatio, 2);
      renderer.setSize(w, h);
      renderer.setPixelRatio(dpr);
      uniforms.uResolution.value.set(w * dpr, h * dpr);
    };
    resize();
    window.addEventListener('resize', resize);
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    // 鼠标交互：移动、悬停、点击脉冲
    const onMouseMove = (e: MouseEvent) => {
      const rect = mount.getBoundingClientRect();
      mouseRef.current[0] = (e.clientX - rect.left) / rect.width - 0.5;
      mouseRef.current[1] = -((e.clientY - rect.top) / rect.height - 0.5);
    };
    const onMouseEnter = () => { isHoveredRef.current = true; };
    const onMouseLeave = () => {
      isHoveredRef.current = false;
      mouseRef.current[0] = 0; mouseRef.current[1] = 0;
    };
    const onClick = () => { burstRef.current = 1; };

    mount.addEventListener('mousemove', onMouseMove);
    mount.addEventListener('mouseenter', onMouseEnter);
    mount.addEventListener('mouseleave', onMouseLeave);
    mount.addEventListener('click', onClick);

    // 动画循环：每帧从 propsRef 读取最新 props 写入 uniforms
    let frameId = 0;
    const animate = (t: number) => {
      frameId = requestAnimationFrame(animate);
      const p = propsRef.current;
      if (!p) return;

      // 平滑鼠标与悬停过渡（线性插值，0.08 衰减系数）
      smoothMouseRef.current[0] += (mouseRef.current[0] - smoothMouseRef.current[0]) * 0.08;
      smoothMouseRef.current[1] += (mouseRef.current[1] - smoothMouseRef.current[1]) * 0.08;
      hoverAmountRef.current += ((isHoveredRef.current ? 1 : 0) - hoverAmountRef.current) * 0.08;
      burstRef.current *= 0.95;
      if (burstRef.current < 0.001) burstRef.current = 0;

      // 同步 uniforms
      uniforms.uTime.value = t * 0.001 * p.speed;
      uniforms.uAttenuation.value = p.attenuation;
      uniforms.uColor.value.set(p.color);
      uniforms.uColorTwo.value.set(p.colorTwo);
      uniforms.uLineThickness.value = p.lineThickness;
      uniforms.uBaseRadius.value = p.baseRadius;
      uniforms.uRadiusStep.value = p.radiusStep;
      uniforms.uScaleRate.value = p.scaleRate;
      uniforms.uRingCount.value = p.ringCount;
      uniforms.uOpacity.value = p.opacity;
      uniforms.uNoiseAmount.value = p.noiseAmount;
      uniforms.uRotation.value = (p.rotation * Math.PI) / 180;
      uniforms.uRingGap.value = p.ringGap;
      uniforms.uFadeIn.value = p.fadeIn;
      uniforms.uFadeOut.value = p.fadeOut;
      uniforms.uMouse.value.set(smoothMouseRef.current[0], smoothMouseRef.current[1]);
      uniforms.uMouseInfluence.value = p.followMouse ? p.mouseInfluence : 0;
      uniforms.uHoverAmount.value = hoverAmountRef.current;
      uniforms.uHoverScale.value = p.hoverScale;
      uniforms.uParallax.value = p.parallax;
      uniforms.uBurst.value = p.clickBurst ? burstRef.current : 0;

      renderer.render(scene, camera);
    };
    frameId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', resize);
      ro.disconnect();
      mount.removeEventListener('mousemove', onMouseMove);
      mount.removeEventListener('mouseenter', onMouseEnter);
      mount.removeEventListener('mouseleave', onMouseLeave);
      mount.removeEventListener('click', onClick);
      mount.removeChild(renderer.domElement);
      renderer.dispose();
      material.dispose();
      quad.geometry.dispose();
    };
    // 引擎仅初始化一次，props 变化通过 propsRef 在 animate 中实时读取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return mountRef;
}
