import React, { useEffect, useRef, useState } from 'react';
import {
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  useReducedMotion,
} from 'motion/react';
import './index.css';

export interface TiltCardProps {
  /** 卡片内容 */
  children: React.ReactNode;
  /** 额外样式类名 */
  className?: string;
  /** 内联样式 */
  style?: React.CSSProperties;
  /** 最大倾斜角度（度），默认 12 */
  maxTilt?: number;
  /** 透视距离（px），默认 800 */
  perspective?: number;
  /** 悬停缩放比例，默认 1.02 */
  scale?: number;
  /** 基线错落偏移量（px），用于非对称构图，默认 0 */
  offset?: number;
  /** 点击回调 */
  onClick?: () => void;
}

/**
 * 3D 倾斜卡片组件
 *
 * 鼠标悬停时卡片随光标位置进行 3D 倾斜，使用 Spring 物理动画实现丝滑过渡。
 * 仅在桌面端（hover: hover 且 pointer: fine）启用，移动端禁用以节省性能。
 * 遵守 prefers-reduced-motion 偏好，降级为静态卡片。
 *
 * 设计规范引用：
 * - 6.1 极致丝滑：仅操作 transform 与 opacity
 * - 6.2 Spring 物理动画
 * - 3.2 非对称构图：intentional offset
 */
const TiltCard: React.FC<TiltCardProps> = ({
  children,
  className = '',
  style,
  maxTilt = 12,
  perspective = 800,
  scale = 1.02,
  offset = 0,
  onClick,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const [isDesktop, setIsDesktop] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    setIsDesktop(mq.matches);
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const isActive = isDesktop && !prefersReducedMotion;

  const x = useMotionValue(0);
  const y = useMotionValue(0);

  const springConfig = { stiffness: 300, damping: 25, mass: 0.5 };
  const xSpring = useSpring(x, springConfig);
  const ySpring = useSpring(y, springConfig);

  const rotateX = useTransform(ySpring, [-0.5, 0.5], [maxTilt, -maxTilt]);
  const rotateY = useTransform(xSpring, [-0.5, 0.5], [-maxTilt, maxTilt]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isActive || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const xValue = (e.clientX - rect.left) / rect.width - 0.5;
    const yValue = (e.clientY - rect.top) / rect.height - 0.5;
    x.set(xValue);
    y.set(yValue);
  };

  const handleMouseLeave = () => {
    x.set(0);
    y.set(0);
  };

  return (
    <div
      className={`tilt-card-wrapper ${className}`}
      style={{ perspective: isActive ? `${perspective}px` : undefined, ...style }}
    >
      <motion.div
        ref={ref}
        className="tilt-card"
        style={
          isActive
            ? {
                rotateX,
                rotateY,
                transformStyle: 'preserve-3d',
                marginTop: offset,
              }
            : { marginTop: offset }
        }
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={onClick}
        whileHover={isActive ? { scale } : undefined}
        transition={{ type: 'spring', stiffness: 300, damping: 25 }}
      >
        {children}
      </motion.div>
    </div>
  );
};

export default TiltCard;
