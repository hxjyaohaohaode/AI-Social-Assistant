import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import './Dissipate.css';

export interface DissipateProps {
    /** 形状变体（0-3），默认 0 */
    variation?: 0 | 1 | 2 | 3;
    /** 像素比，默认使用设备像素比 */
    pixelRatioProp?: number;
    /** 形状尺寸，默认 1.2 */
    shapeSize?: number;
    /** 圆角程度，默认 0.4 */
    roundness?: number;
    /** 边框粗细，默认 0.05 */
    borderSize?: number;
    /** 鼠标悬停圆尺寸，默认 0.3 */
    circleSize?: number;
    /** 鼠标悬停圆边缘柔和度，默认 0.5 */
    circleEdge?: number;
    /** 额外类名 */
    className?: string;
}

const vertexShader = /* glsl */ `
varying vec2 v_texcoord;
void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    v_texcoord = uv;
}
`;

const fragmentShader = /* glsl */ `
varying vec2 v_texcoord;

uniform vec2 u_mouse;
uniform vec2 u_resolution;
uniform float u_pixelRatio;

uniform float u_shapeSize;
uniform float u_roundness;
uniform float u_borderSize;
uniform float u_circleSize;
uniform float u_circleEdge;

#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif
#ifndef TWO_PI
#define TWO_PI 6.2831853071795864769252867665590
#endif

#ifndef VAR
#define VAR 0
#endif

vec2 coord(in vec2 p) {
    p = p / u_resolution.xy;
    if (u_resolution.x > u_resolution.y) {
        p.x *= u_resolution.x / u_resolution.y;
        p.x += (u_resolution.y - u_resolution.x) / u_resolution.y / 2.0;
    } else {
        p.y *= u_resolution.y / u_resolution.x;
        p.y += (u_resolution.x - u_resolution.y) / u_resolution.x / 2.0;
    }
    p -= 0.5;
    p *= vec2(-1.0, 1.0);
    return p;
}

#define st0 coord(gl_FragCoord.xy)
#define mx coord(u_mouse * u_pixelRatio)

float sdRoundRect(vec2 p, vec2 b, float r) {
    vec2 d = abs(p - 0.5) * 4.2 - b + vec2(r);
    return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - r;
}
float sdCircle(in vec2 st, in vec2 center) {
    return length(st - center) * 2.0;
}
float sdPoly(in vec2 p, in float w, in int sides) {
    float a = atan(p.x, p.y) + PI;
    float r = TWO_PI / float(sides);
    float d = cos(floor(0.5 + a / r) * r - a) * length(max(abs(p) * 1.0, 0.0));
    return d * 2.0 - w;
}

float aastep(float threshold, float value) {
    float afwidth = length(vec2(dFdx(value), dFdy(value))) * 0.70710678118654757;
    return smoothstep(threshold - afwidth, threshold + afwidth, value);
}
float fill(in float x) { return 1.0 - aastep(0.0, x); }
float stroke(float x, float size, float w, float edge) {
    float d = smoothstep(size - edge, size + edge, x + w * 0.5) - smoothstep(size - edge, size + edge, x - w * 0.5);
    return clamp(d, 0.0, 1.0);
}

float strokeAA(float x, float size, float w, float edge) {
    float afwidth = length(vec2(dFdx(x), dFdy(x))) * 0.70710678;
    float d = smoothstep(size - edge - afwidth, size + edge + afwidth, x + w * 0.5)
            - smoothstep(size - edge - afwidth, size + edge + afwidth, x - w * 0.5);
    return clamp(d, 0.0, 1.0);
}

void main() {
    vec2 st = st0 + 0.5;
    vec2 posMouse = mx * vec2(1., -1.) + 0.5;

    float size = u_shapeSize;
    float roundness = u_roundness;
    float borderSize = u_borderSize;
    float circleSize = u_circleSize;
    float circleEdge = u_circleEdge;

    float sdfCircle = fill(
        sdCircle(st, posMouse),
        circleSize,
        circleEdge
    );

    float sdf;
    if (VAR == 0) {
        sdf = sdRoundRect(st, vec2(size), roundness);
        sdf = strokeAA(sdf, 0.0, borderSize, sdfCircle) * 4.0;
    } else if (VAR == 1) {
        sdf = sdCircle(st, vec2(0.5));
        sdf = fill(sdf, 0.6, sdfCircle) * 1.2;
    } else if (VAR == 2) {
        sdf = sdCircle(st, vec2(0.5));
        sdf = strokeAA(sdf, 0.58, 0.02, sdfCircle) * 4.0;
    } else if (VAR == 3) {
        sdf = sdPoly(st - vec2(0.5, 0.45), 0.3, 3);
        sdf = fill(sdf, 0.05, sdfCircle) * 1.4;
    }

    // 改造：颜色从原版纯白 vec3(1.0) 改为主色 #4A6FA5 的归一化 RGB
    vec3 color = vec3(0.290, 0.435, 0.647);
    float alpha = sdf;
    gl_FragColor = vec4(color.rgb, alpha);
}
`;

/**
 * 涣散形状组件
 *
 * 基于 Three.js ShaderMaterial，渲染随鼠标交互的涣散形状边缘。
 * 改造点：
 * - 形状颜色从纯白改为主色 #4A6FA5，遵守纯硬色禁令
 * - 尊重 prefers-reduced-motion，降级为无鼠标交互的静态渲染
 * - 使用 ResizeObserver 自适应容器尺寸
 *
 * 设计规范引用：
 * - 2.4 微渐变规范：形状边缘的柔和过渡
 * - 7.3 内容深度融合：形状与背景融合
 */
const Dissipate: React.FC<DissipateProps> = ({
    variation = 0,
    pixelRatioProp,
    shapeSize = 1.2,
    roundness = 0.4,
    borderSize = 0.05,
    circleSize = 0.3,
    circleEdge = 0.5,
    className = '',
}) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const reducedMotionRef = useRef(false);

    useEffect(() => {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        reducedMotionRef.current = mq.matches;
    }, []);

    const effectivePixelRatio = pixelRatioProp ?? Math.min(window.devicePixelRatio || 1, 2);

    useEffect(() => {
        const mount = mountRef.current;
        if (!mount) return;

        let active = true;
        let animationFrameId = 0;
        let lastTime = 0;

        const vMouse = new THREE.Vector2();
        const vMouseDamp = new THREE.Vector2();
        const vResolution = new THREE.Vector2();

        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera();
        camera.position.z = 1;

        const renderer = new THREE.WebGLRenderer({ alpha: true });
        renderer.setClearColor(0x000000, 0);
        mount.appendChild(renderer.domElement);

        const geo = new THREE.PlaneGeometry(1, 1);
        const material = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            uniforms: {
                u_mouse: { value: vMouseDamp },
                u_resolution: { value: vResolution },
                u_pixelRatio: { value: effectivePixelRatio },
                u_shapeSize: { value: shapeSize },
                u_roundness: { value: roundness },
                u_borderSize: { value: borderSize },
                u_circleSize: { value: circleSize },
                u_circleEdge: { value: circleEdge },
            },
            defines: { VAR: variation },
            transparent: true,
        });

        const quad = new THREE.Mesh(geo, material);
        scene.add(quad);

        const onPointerMove = (e: MouseEvent) => {
            if (!mount) return;
            const rect = mount.getBoundingClientRect();
            vMouse.set(e.clientX - rect.left, e.clientY - rect.top);
        };

        document.addEventListener('mousemove', onPointerMove);
        document.addEventListener('pointermove', onPointerMove as EventListener);

        const resize = () => {
            if (!active || !mount) return;
            const w = mount.clientWidth;
            const h = mount.clientHeight;
            const dpr = Math.min(window.devicePixelRatio, 2);

            renderer.setSize(w, h);
            renderer.setPixelRatio(dpr);

            camera.left = -w / 2;
            camera.right = w / 2;
            camera.top = h / 2;
            camera.bottom = -h / 2;
            camera.updateProjectionMatrix();

            quad.scale.set(w, h, 1);
            vResolution.set(w, h).multiplyScalar(dpr);
            material.uniforms.u_pixelRatio.value = dpr;
        };

        resize();
        window.addEventListener('resize', resize);

        const ro = new ResizeObserver(() => {
            if (!active) return;
            resize();
        });
        ro.observe(mount);

        const update = () => {
            if (!active) return;
            const time = performance.now() * 0.001;
            const dt = time - lastTime;
            lastTime = time;

            // reduced-motion 时不跟随鼠标
            if (!reducedMotionRef.current) {
                vMouseDamp.x = THREE.MathUtils.damp(vMouseDamp.x, vMouse.x, 8, dt);
                vMouseDamp.y = THREE.MathUtils.damp(vMouseDamp.y, vMouse.y, 8, dt);
            }

            renderer.render(scene, camera);
            animationFrameId = requestAnimationFrame(update);
        };
        update();

        return () => {
            active = false;
            cancelAnimationFrame(animationFrameId);
            window.removeEventListener('resize', resize);
            ro.disconnect();
            document.removeEventListener('mousemove', onPointerMove);
            document.removeEventListener('pointermove', onPointerMove as EventListener);
            if (mount.contains(renderer.domElement)) {
                mount.removeChild(renderer.domElement);
            }
            renderer.dispose();
            renderer.forceContextLoss();
        };
    }, [variation, effectivePixelRatio, shapeSize, roundness, borderSize, circleSize, circleEdge]);

    return <div className={`dissipate-container ${className}`} ref={mountRef} />;
};

export default Dissipate;
export { Dissipate };
