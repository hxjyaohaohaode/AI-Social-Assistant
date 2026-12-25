import {
  useEffect,
  useRef,
  createElement,
  type ElementType,
  type ReactNode,
  type HTMLAttributes,
} from 'react';
import { gsap } from 'gsap';
import { useTypewriter, type VariableSpeed } from './useTypewriter';
import './TextType.css';

/**
 * TextType —— 打字机效果文字组件
 *
 * 设计要点：
 * 1. 支持单句或句子数组循环打字/删除，可反向（右→左）打字。
 * 2. 通过 gsap 驱动光标 yoyo 闪烁，支持隐藏打字中的光标。
 * 3. 支持 variableSpeed 随机打字速度、startOnVisible 视口可见才开始、
 *    每句独立颜色与句子完成回调。
 * 4. 浅色主题适配：样式不引入纯硬色，颜色由消费方通过 textColors 控制。
 * 5. 可访问性：尊重 prefers-reduced-motion，reduce motion 时直接显示完整文本、
 *    光标静态不闪烁，由 useTypewriter 与光标 effect 协同处理。
 *
 * 核心打字逻辑抽离至 useTypewriter Hook，便于复用。
 */

export type { VariableSpeed } from './useTypewriter';

export interface TextTypeProps
  extends Omit<HTMLAttributes<HTMLElement>, 'children' | 'color'> {
  /** 要打字显示的文本或文本数组 */
  text: string | string[];
  /** 渲染的 HTML 标签或自定义组件，默认 div */
  as?: ElementType;
  /** 打字速度（毫秒/字符） */
  typingSpeed?: number;
  /** 开始打字前的初始延迟（毫秒） */
  initialDelay?: number;
  /** 打完一句后、开始删除前的停留时长（毫秒） */
  pauseDuration?: number;
  /** 删除速度（毫秒/字符） */
  deletingSpeed?: number;
  /** 是否在句子数组间循环 */
  loop?: boolean;
  /** 是否显示光标 */
  showCursor?: boolean;
  /** 打字时是否隐藏光标 */
  hideCursorWhileTyping?: boolean;
  /** 光标字符或 React 节点 */
  cursorCharacter?: ReactNode;
  /** 光标闪烁动画时长（秒） */
  cursorBlinkDuration?: number;
  /** 光标附加类名 */
  cursorClassName?: string;
  /** 每句话对应的颜色数组，按下标取模 */
  textColors?: string[];
  /** 随机打字速度范围，提供则覆盖 typingSpeed */
  variableSpeed?: VariableSpeed;
  /** 每句打字完成时回调 */
  onSentenceComplete?: (sentence: string, index: number) => void;
  /** 是否等组件进入视口后才开始打字 */
  startOnVisible?: boolean;
  /** 反向打字模式（从右到左） */
  reverseMode?: boolean;
}

const TextType = ({
  text,
  as: Component = 'div',
  typingSpeed = 50,
  initialDelay = 0,
  pauseDuration = 2000,
  deletingSpeed = 30,
  loop = true,
  className = '',
  showCursor = true,
  hideCursorWhileTyping = false,
  cursorCharacter = '|',
  cursorClassName = '',
  cursorBlinkDuration = 0.5,
  textColors = [],
  variableSpeed,
  onSentenceComplete,
  startOnVisible = false,
  reverseMode = false,
  ...rest
}: TextTypeProps) => {
  const cursorRef = useRef<HTMLSpanElement | null>(null);

  const {
    displayedText,
    currentTextIndex,
    isDeleting,
    isTyping,
    containerRef,
    prefersReducedMotion,
    currentSentence,
  } = useTypewriter({
    text,
    typingSpeed,
    initialDelay,
    pauseDuration,
    deletingSpeed,
    loop,
    variableSpeed,
    startOnVisible,
    reverseMode,
    onSentenceComplete,
  });

  const getCurrentTextColor = (): string => {
    if (textColors.length === 0) return 'inherit';
    return textColors[currentTextIndex % textColors.length];
  };

  // 光标闪烁：reduce motion 时不闪烁，保持静态可见
  useEffect(() => {
    if (!showCursor || !cursorRef.current) return;
    if (prefersReducedMotion) {
      gsap.set(cursorRef.current, { opacity: 1 });
      return;
    }
    gsap.set(cursorRef.current, { opacity: 1 });
    gsap.to(cursorRef.current, {
      opacity: 0,
      duration: cursorBlinkDuration,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut',
    });
    return () => {
      gsap.killTweensOf(cursorRef.current);
    };
  }, [showCursor, cursorBlinkDuration, prefersReducedMotion]);

  // shouldHideCursor：打字过程中隐藏光标（仅当用户未开启 reduce motion 时生效）
  const shouldHideCursor =
    !prefersReducedMotion &&
    hideCursorWhileTyping &&
    (isTyping || isDeleting);

  return createElement(
    Component as ElementType,
    {
      ref: containerRef,
      className: `text-type ${className}`,
      ...rest,
    } as HTMLAttributes<HTMLElement>,
    <span
      className="text-type__content"
      style={{ color: getCurrentTextColor() || 'inherit' }}
      aria-label={currentSentence}
    >
      {displayedText}
    </span>,
    showCursor && (
      <span
        ref={cursorRef}
        className={`text-type__cursor ${cursorClassName} ${
          shouldHideCursor ? 'text-type__cursor--hidden' : ''
        }`}
        aria-hidden="true"
      >
        {cursorCharacter}
      </span>
    ),
  );
};

export { TextType };
export default TextType;