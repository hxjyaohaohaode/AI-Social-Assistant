import React, { useRef, useState } from 'react';
import './index.css';

export interface ColorRevealProps {
  /** 图片 URL */
  src: string;
  /** 替代文本 */
  alt: string;
  /** 额外类名 */
  className?: string;
  /** 内联样式 */
  style?: React.CSSProperties;
  /** 聚光半径（px），默认 200 */
  radius?: number;
  /** 鼠标跟随阻尼（秒），默认 0.4 */
  damping?: number;
  /** 点击回调 */
  onClick?: () => void;
}

/**
 * 黑白变彩色图片组件
 *
 * 默认显示灰度（黑白）图像，鼠标悬停时光标周围区域变为彩色（聚光灯效果）。
 * 基于 CSS backdrop-filter: grayscale() + radial-gradient mask 实现。
 * 遵守 prefers-reduced-motion 偏好，降级为始终彩色。
 *
 * 设计规范引用：
 * - 7.1 无边框设计：用圆角和阴影定义边界
 * - 2.3 不透明度的运用：通过 mask 实现层次
 * - 6.3 微交互：悬停反馈
 */
const ColorReveal: React.FC<ColorRevealProps> = ({
  src,
  alt,
  className = '',
  style,
  radius = 200,
  damping = 0.4,
  onClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: '50%', y: '50%' });
  const [isHovering, setIsHovering] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  React.useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setPos({ x: `${x}px`, y: `${y}px` });
  };

  const handleEnter = () => setIsHovering(true);
  const handleLeave = () => {
    setIsHovering(false);
    setPos({ x: '50%', y: '50%' });
  };

  // reduced-motion 降级：始终显示彩色
  const showColorAlways = prefersReducedMotion;

  const overlayStyle: React.CSSProperties = showColorAlways
    ? { opacity: 0 }
    : {
      opacity: isHovering ? 0 : 1,
      transition: `opacity ${damping}s var(--spring-medium, cubic-bezier(0.22, 1, 0.36, 1))`,
      backdropFilter: 'grayscale(1)',
      WebkitBackdropFilter: 'grayscale(1)',
      maskImage: `radial-gradient(circle ${radius}px at ${pos.x} ${pos.y}, transparent 0%, transparent 15%, rgba(26,26,30,0.3) 40%, rgba(26,26,30,0.6) 65%, #FAF9F7 100%)`,
      WebkitMaskImage: `radial-gradient(circle ${radius}px at ${pos.x} ${pos.y}, transparent 0%, transparent 15%, rgba(26,26,30,0.3) 40%, rgba(26,26,30,0.6) 65%, #FAF9F7 100%)`,
    };

  return (
    <div
      ref={containerRef}
      className={`color-reveal ${className}`}
      style={style}
      onPointerMove={handleMove}
      onPointerEnter={handleEnter}
      onPointerLeave={handleLeave}
      onClick={onClick}
      role="img"
      aria-label={alt}
    >
      <img src={src} alt={alt} className="color-reveal-img" loading="lazy" />
      {!showColorAlways && <div className="color-reveal-overlay" style={overlayStyle} />}
    </div>
  );
};

export default ColorReveal;
