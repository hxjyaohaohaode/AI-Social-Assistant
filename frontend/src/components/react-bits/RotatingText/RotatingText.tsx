import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
  type ComponentPropsWithoutRef,
} from 'react';
import { motion, AnimatePresence, type Transition, type TargetAndTransition } from 'motion/react';

import './RotatingText.css';

/**
 * RotatingText —— 循环旋转切换的文字组件
 *
 * 设计要点（保留原始 React Bits 全部动效逻辑）：
 * 1. 通过 AnimatePresence + motion.span 实现进出场动画，支持按字符/词/行拆分。
 * 2. 支持 stagger 错峰（first/last/center/random/指定索引）。
 * 3. 通过 forwardRef + useImperativeHandle 暴露 next/previous/jumpTo/reset 命令式 API。
 * 4. 浅色主题适配：样式不含硬色，颜色由消费方通过 mainClassName 控制。
 */

/** 命令式句柄：允许父组件通过 ref 控制文本切换 */
export interface RotatingTextHandle {
  next: () => void;
  previous: () => void;
  jumpTo: (index: number) => void;
  reset: () => void;
}

/** stagger 起始位置：预置关键字或具体字符索引 */
export type StaggerFrom = 'first' | 'last' | 'center' | 'random' | number;

/** AnimatePresence 模式 */
export type AnimatePresenceMode = 'wait' | 'sync' | 'popLayout';

/** motion.span 的 props，用于推导可透传的 rest */
type MotionSpanProps = ComponentPropsWithoutRef<typeof motion.span>;

export interface RotatingTextProps
  extends Omit<
    MotionSpanProps,
    'transition' | 'children' | 'ref' | 'initial' | 'animate' | 'exit' | 'layout'
  > {
  /** 要轮换的文本数组 */
  texts: string[];
  /** 动画过渡配置，默认 spring */
  transition?: Transition;
  /** 每个元素的初始动画状态 */
  initial?: TargetAndTransition;
  /** 元素进场动画状态 */
  animate?: TargetAndTransition;
  /** 元素退场动画状态 */
  exit?: TargetAndTransition;
  /** AnimatePresence 模式 */
  animatePresenceMode?: AnimatePresenceMode;
  /** AnimatePresence 是否执行初始动画 */
  animatePresenceInitial?: boolean;
  /** 文本轮换间隔（毫秒） */
  rotationInterval?: number;
  /** 每个字符动画之间的延迟（秒） */
  staggerDuration?: number;
  /** stagger 起始位置 */
  staggerFrom?: StaggerFrom;
  /** 是否在最后一条后回到第一条 */
  loop?: boolean;
  /** 是否自动轮换 */
  auto?: boolean;
  /** 拆分方式：characters/words/lines 或自定义分隔符 */
  splitBy?: string;
  /** 切换到下一条时回调 */
  onNext?: (index: number) => void;
  /** 主容器附加类名 */
  mainClassName?: string;
  /** 每个拆分组（如单词）容器的附加类名 */
  splitLevelClassName?: string;
  /** 每个独立动画元素的附加类名 */
  elementLevelClassName?: string;
}

/** 拼接类名工具，过滤 falsy 值 */
function cn(...classes: Array<string | undefined | null | false>): string {
  return classes.filter(Boolean).join(' ');
}

/** 拆分后的单词/行结构 */
interface SplitPart {
  characters: string[];
  needsSpace: boolean;
}

const RotatingText = forwardRef<RotatingTextHandle, RotatingTextProps>((props, ref) => {
  const {
    texts,
    transition = { type: 'spring', damping: 25, stiffness: 300 },
    initial = { y: '100%', opacity: 0 },
    animate = { y: 0, opacity: 1 },
    exit = { y: '-120%', opacity: 0 },
    animatePresenceMode = 'wait',
    animatePresenceInitial = false,
    rotationInterval = 2000,
    staggerDuration = 0,
    staggerFrom = 'first',
    loop = true,
    auto = true,
    splitBy = 'characters',
    onNext,
    mainClassName,
    splitLevelClassName,
    elementLevelClassName,
    ...rest
  } = props;

  const [currentTextIndex, setCurrentTextIndex] = useState<number>(0);

  const splitIntoCharacters = (text: string): string[] => {
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter !== 'undefined') {
      const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
      return Array.from(segmenter.segment(text), (segment) => segment.segment);
    }
    return Array.from(text);
  };

  const elements = useMemo<SplitPart[]>(() => {
    const currentText = texts[currentTextIndex] ?? '';
    if (splitBy === 'characters') {
      const words = currentText.split(' ');
      return words.map((word, i) => ({
        characters: splitIntoCharacters(word),
        needsSpace: i !== words.length - 1,
      }));
    }
    if (splitBy === 'words') {
      return currentText.split(' ').map((word, i, arr) => ({
        characters: [word],
        needsSpace: i !== arr.length - 1,
      }));
    }
    if (splitBy === 'lines') {
      return currentText.split('\n').map((line, i, arr) => ({
        characters: [line],
        needsSpace: i !== arr.length - 1,
      }));
    }

    return currentText.split(splitBy).map((part, i, arr) => ({
      characters: [part],
      needsSpace: i !== arr.length - 1,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texts, currentTextIndex, splitBy]);

  const getStaggerDelay = useCallback(
    (index: number, totalChars: number): number => {
      const total = totalChars;
      if (staggerFrom === 'first') return index * staggerDuration;
      if (staggerFrom === 'last') return (total - 1 - index) * staggerDuration;
      if (staggerFrom === 'center') {
        const center = Math.floor(total / 2);
        return Math.abs(center - index) * staggerDuration;
      }
      if (staggerFrom === 'random') {
        const randomIndex = Math.floor(Math.random() * total);
        return Math.abs(randomIndex - index) * staggerDuration;
      }
      // staggerFrom 为具体数字（字符索引）
      return Math.abs((staggerFrom as number) - index) * staggerDuration;
    },
    [staggerFrom, staggerDuration],
  );

  const handleIndexChange = useCallback(
    (newIndex: number) => {
      setCurrentTextIndex(newIndex);
      if (onNext) onNext(newIndex);
    },
    [onNext],
  );

  const next = useCallback(() => {
    const nextIndex =
      currentTextIndex === texts.length - 1 ? (loop ? 0 : currentTextIndex) : currentTextIndex + 1;
    if (nextIndex !== currentTextIndex) {
      handleIndexChange(nextIndex);
    }
  }, [currentTextIndex, texts.length, loop, handleIndexChange]);

  const previous = useCallback(() => {
    const prevIndex =
      currentTextIndex === 0 ? (loop ? texts.length - 1 : currentTextIndex) : currentTextIndex - 1;
    if (prevIndex !== currentTextIndex) {
      handleIndexChange(prevIndex);
    }
  }, [currentTextIndex, texts.length, loop, handleIndexChange]);

  const jumpTo = useCallback(
    (index: number) => {
      const validIndex = Math.max(0, Math.min(index, texts.length - 1));
      if (validIndex !== currentTextIndex) {
        handleIndexChange(validIndex);
      }
    },
    [texts.length, currentTextIndex, handleIndexChange],
  );

  const reset = useCallback(() => {
    if (currentTextIndex !== 0) {
      handleIndexChange(0);
    }
  }, [currentTextIndex, handleIndexChange]);

  useImperativeHandle(
    ref,
    () => ({
      next,
      previous,
      jumpTo,
      reset,
    }),
    [next, previous, jumpTo, reset],
  );

  useEffect(() => {
    if (!auto) return;
    const intervalId = setInterval(next, rotationInterval);
    return () => clearInterval(intervalId);
  }, [next, rotationInterval, auto]);

  return (
    <motion.span
      className={cn('text-rotate', mainClassName ?? '')}
      {...rest}
      layout
      transition={transition}
    >
      <span className="text-rotate-sr-only">{texts[currentTextIndex]}</span>
      <AnimatePresence mode={animatePresenceMode} initial={animatePresenceInitial}>
        <motion.span
          key={currentTextIndex}
          className={cn(splitBy === 'lines' ? 'text-rotate-lines' : 'text-rotate')}
          layout
          aria-hidden="true"
        >
          {elements.map((wordObj, wordIndex, array) => {
            const previousCharsCount = array
              .slice(0, wordIndex)
              .reduce((sum, word) => sum + word.characters.length, 0);
            const totalChars = array.reduce((sum, word) => sum + word.characters.length, 0);
            return (
              <span key={wordIndex} className={cn('text-rotate-word', splitLevelClassName ?? '')}>
                {wordObj.characters.map((char, charIndex) => (
                  <motion.span
                    key={charIndex}
                    initial={initial}
                    animate={animate}
                    exit={exit}
                    transition={{
                      ...transition,
                      delay: getStaggerDelay(previousCharsCount + charIndex, totalChars),
                    }}
                    className={cn('text-rotate-element', elementLevelClassName ?? '')}
                  >
                    {char}
                  </motion.span>
                ))}
                {wordObj.needsSpace && <span className="text-rotate-space"> </span>}
              </span>
            );
          })}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
});

RotatingText.displayName = 'RotatingText';

export { RotatingText };
export default RotatingText;
