import {
  useEffect,
  useRef,
  useMemo,
  type ReactNode,
  type RefObject,
} from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { motion, useReducedMotion } from 'motion/react';

import './ScrollReveal.css';

// 注册 ScrollTrigger 插件。在模块加载时执行一次，重复注册是安全的。
gsap.registerPlugin(ScrollTrigger);

/**
 * ScrollReveal —— 滚动入场动效组件（双模式）
 *
 * 设计要点：
 * 1. text 模式（默认，当 children 为字符串时启用）：
 *    容器整体随滚动从 baseRotation 旋转回 0；每个单词随滚动从 baseOpacity / blurStrength
 *    渐显并去模糊，带 stagger。保留原始 React Bits 全部动效逻辑。
 * 2. block 模式（当 children 为非字符串 ReactNode，或显式 mode="block" 时启用）：
 *    用 motion 的 whileInView 实现进入视口时一次性 Spring 入场（从下方滑入 + 错峰 delay）。
 *    适用于包裹内容区块（卡片、面板等），遵循《界面设计规范.md》第六章 Spring 物理动画要求。
 * 3. 可访问性：block 模式通过 useReducedMotion 自动降级（reduce motion 时直接显示无动画）；
 *    text 模式通过 CSS @media (prefers-reduced-motion: reduce) 降级。
 * 4. 浅色主题适配：样式不含硬色，文字色继承上下文。
 */

export interface ScrollRevealProps {
  /** 要动画的文本或元素；字符串走 text 模式，其他 ReactNode 走 block 模式 */
  children?: ReactNode;
  /** 可选的滚动容器 ref，未提供则使用 window（仅 text 模式生效） */
  scrollContainerRef?: RefObject<HTMLElement | null> | null;
  /** 显式指定模式；未提供则根据 children 类型自动判断 */
  mode?: 'text' | 'block';

  // ===== text 模式参数 =====
  /** 是否启用模糊动画（text 模式） */
  enableBlur?: boolean;
  /** 单词初始透明度（text 模式） */
  baseOpacity?: number;
  /** 容器起始旋转角度（度，text 模式） */
  baseRotation?: number;
  /** 起始模糊强度（像素，text 模式） */
  blurStrength?: number;
  /** 文本附加类名（text 模式） */
  textClassName?: string;
  /** 容器旋转动画的 scrollTrigger 终点（text 模式） */
  rotationEnd?: string;
  /** 单词透明度/模糊动画的 scrollTrigger 终点（text 模式） */
  wordAnimationEnd?: string;

  // ===== block 模式参数 =====
  /** block 模式入场延迟（秒），用于手动错峰（推荐 0.03–0.08 步进） */
  delay?: number;
  /** block 模式从下方滑入距离（像素），默认 24 */
  y?: number;
  /** block 模式 Spring 刚度，默认 170（中等元素平滑过渡） */
  springStiffness?: number;
  /** block 模式 Spring 阻尼，默认 24 */
  springDamping?: number;
  /** block 模式是否只动画一次，默认 true */
  once?: boolean;
  /** 视口进入阈值偏移（margin），默认 '0px 0px -10% 0px' */
  viewportMargin?: string;

  /** 容器附加类名（两种模式通用） */
  containerClassName?: string;
}

/** text 模式：滚动驱动的逐词揭示（保留原始 gsap ScrollTrigger 逻辑） */
const TextModeReveal = ({
  children,
  scrollContainerRef,
  enableBlur,
  baseOpacity,
  baseRotation,
  blurStrength,
  containerClassName,
  textClassName,
  rotationEnd,
  wordAnimationEnd,
}: ScrollRevealProps) => {
  const containerRef = useRef<HTMLHeadingElement | null>(null);

  const splitText = useMemo<ReactNode[]>(() => {
    const text = typeof children === 'string' ? children : '';
    return text.split(/(\s+)/).map((word, index) => {
      if (word.match(/^\s+$/)) return word;
      return (
        <span className="word" key={index}>
          {word}
        </span>
      );
    });
  }, [children]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scroller =
      scrollContainerRef && scrollContainerRef.current ? scrollContainerRef.current : window;

    gsap.fromTo(
      el,
      { transformOrigin: '0% 50%', rotate: baseRotation ?? 3 },
      {
        ease: 'none',
        rotate: 0,
        scrollTrigger: {
          trigger: el,
          scroller,
          start: 'top bottom',
          end: rotationEnd ?? 'bottom bottom',
          scrub: true,
        },
      },
    );

    const wordElements = el.querySelectorAll<HTMLElement>('.word');

    gsap.fromTo(
      wordElements,
      { opacity: baseOpacity ?? 0.1, willChange: 'opacity' },
      {
        ease: 'none',
        opacity: 1,
        stagger: 0.05,
        scrollTrigger: {
          trigger: el,
          scroller,
          start: 'top bottom-=20%',
          end: wordAnimationEnd ?? 'bottom bottom',
          scrub: true,
        },
      },
    );

    if (enableBlur) {
      gsap.fromTo(
        wordElements,
        { filter: `blur(${blurStrength ?? 4}px)` },
        {
          ease: 'none',
          filter: 'blur(0px)',
          stagger: 0.05,
          scrollTrigger: {
            trigger: el,
            scroller,
            start: 'top bottom-=20%',
            end: wordAnimationEnd ?? 'bottom bottom',
            scrub: true,
          },
        },
      );
    }

    return () => {
      ScrollTrigger.getAll().forEach((trigger) => trigger.kill());
    };
  }, [
    scrollContainerRef,
    enableBlur,
    baseRotation,
    baseOpacity,
    rotationEnd,
    wordAnimationEnd,
    blurStrength,
  ]);

  return (
    <h2 ref={containerRef} className={`scroll-reveal ${containerClassName ?? ''}`}>
      <p className={`scroll-reveal-text ${textClassName ?? ''}`}>{splitText}</p>
    </h2>
  );
};

/** block 模式：进入视口时 Spring 一次性入场（从下方滑入 + 错峰 delay） */
const BlockModeReveal = ({
  children,
  delay = 0,
  y = 24,
  springStiffness = 170,
  springDamping = 24,
  once = true,
  viewportMargin = '0px 0px -10% 0px',
  containerClassName,
}: ScrollRevealProps) => {
  const reduce = useReducedMotion();

  // reduce motion：直接显示，无动画
  const motionProps = reduce
    ? {}
    : {
        initial: { opacity: 0, y },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once, margin: viewportMargin },
        transition: {
          type: 'spring' as const,
          stiffness: springStiffness,
          damping: springDamping,
          delay,
        },
      };

  return (
    <motion.div className={`scroll-reveal-block ${containerClassName ?? ''}`} {...motionProps}>
      {children}
    </motion.div>
  );
};

const ScrollReveal = (props: ScrollRevealProps) => {
  // 模式判定：显式 mode 优先，否则 children 为字符串走 text 模式，否则 block 模式
  const isTextMode =
    props.mode === 'text' || (props.mode === undefined && typeof props.children === 'string');

  if (isTextMode) {
    return <TextModeReveal {...props} />;
  }
  return <BlockModeReveal {...props} />;
};

export { ScrollReveal };
export default ScrollReveal;