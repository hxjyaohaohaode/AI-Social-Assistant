import { useEffect, useMemo, useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import './index.css';

gsap.registerPlugin(ScrollTrigger);

export interface ScrollFloatProps {
  /** 要动画的内容。如果是字符串，将拆分为逐字符动画 */
  children: React.ReactNode;
  /** 滚动容器 ref，默认为 window */
  scrollContainerRef?: React.RefObject<HTMLElement>;
  /** 容器额外类名 */
  containerClassName?: string;
  /** 文本额外类名 */
  textClassName?: string;
  /** 动画时长（秒），默认 1 */
  animationDuration?: number;
  /** GSAP 缓动函数，默认 'back.inOut(2)' */
  ease?: string;
  /** ScrollTrigger 起始位置，默认 'center bottom+=50%' */
  scrollStart?: string;
  /** ScrollTrigger 结束位置，默认 'bottom bottom-=40%' */
  scrollEnd?: string;
  /** 每个字符的动画延迟（秒），默认 0.03 */
  stagger?: number;
  /** 渲染的 HTML 标签，默认 'h2'（仅支持 HTML 元素，不支持 SVG） */
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'div' | 'span' | 'p' | 'section' | 'article' | 'header' | 'footer' | 'main' | 'nav';
}

/**
 * 滚动浮动文字组件
 *
 * 基于 GSAP ScrollTrigger，当文字进入视口时逐字符从下方浮动入场。
 * 遵守 prefers-reduced-motion 偏好，降级为直接显示。
 *
 * 设计规范引用：
 * - 6.4 渐进式动效：逐字符错峰入场
 * - 8.3 滚动叙事：滚动触发动画
 */
const ScrollFloat: React.FC<ScrollFloatProps> = ({
  children,
  scrollContainerRef,
  containerClassName = '',
  textClassName = '',
  animationDuration = 1,
  ease = 'back.inOut(2)',
  scrollStart = 'center bottom+=50%',
  scrollEnd = 'bottom bottom-=40%',
  stagger = 0.03,
  as: Tag = 'h2',
}) => {
  const containerRef = useRef<HTMLElement>(null);

  const splitText = useMemo(() => {
    const text = typeof children === 'string' ? children : '';
    return text.split('').map((char, index) => (
      <span className="scroll-float-char" key={index}>
        {char === ' ' ? '\u00A0' : char}
      </span>
    ));
  }, [children]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const charElements = el.querySelectorAll('.scroll-float-char');

    if (prefersReducedMotion) {
      gsap.set(charElements, { opacity: 1, y: 0 });
      return;
    }

    const scroller =
      scrollContainerRef && scrollContainerRef.current ? scrollContainerRef.current : window;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        charElements,
        {
          willChange: 'opacity, transform',
          opacity: 0,
          yPercent: 120,
          scaleY: 2.3,
          scaleX: 0.7,
          transformOrigin: '50% 0%',
        },
        {
          duration: animationDuration,
          ease,
          opacity: 1,
          yPercent: 0,
          scaleY: 1,
          scaleX: 1,
          stagger,
          scrollTrigger: {
            trigger: el,
            scroller,
            start: scrollStart,
            end: scrollEnd,
            scrub: true,
          },
        },
      );
    });

    return () => ctx.revert();
  }, [scrollContainerRef, animationDuration, ease, scrollStart, scrollEnd, stagger]);

  return (
    <Tag ref={containerRef as React.Ref<HTMLHeadingElement>} className={`scroll-float ${containerClassName}`}>
      <span className={`scroll-float-text ${textClassName}`}>
        {typeof children === 'string' ? splitText : children}
      </span>
    </Tag>
  );
};

export default ScrollFloat;
