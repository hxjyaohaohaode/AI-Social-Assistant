import {
  useEffect,
  useRef,
  useState,
  useMemo,
  useCallback,
  type RefObject,
} from 'react';

/**
 * useTypewriter —— 打字机核心逻辑 Hook
 *
 * 设计意图：
 * 将 TextType 组件中"多句循环打字 / 删除 / 视口可见才启动"的状态机抽离为可复用 Hook，
 * 便于其他需要循环打字效果的场景（如欢迎语、轮播标语）复用，遵循单一职责。
 *
 * 与 SpriteChat 流式输出的区别：
 * 本 Hook 处理"完整文本已知、本地模拟逐字打字"的场景；
 * SpriteChat 的流式输出是"文本逐步从服务端到达、本地逐字追上"，二者状态机不同，
 * 因此 SpriteChat 不直接复用本 Hook，而是独立实现并各自遵守 prefers-reduced-motion。
 *
 * 可访问性：
 * 检测 prefers-reduced-motion。当用户启用"减少动态效果"时，直接显示当前句完整文本，
 * 不做逐字打字、不循环切换，避免前庭功能敏感用户产生不适。
 */

/** 变速打字范围（毫秒），用于模拟真人打字节奏 */
export interface VariableSpeed {
  min: number;
  max: number;
}

export interface UseTypewriterOptions {
  /** 要打字显示的文本或文本数组 */
  text: string | string[];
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
  /** 随机打字速度范围，提供则覆盖 typingSpeed */
  variableSpeed?: VariableSpeed;
  /** 是否等组件进入视口后才开始打字 */
  startOnVisible?: boolean;
  /** 反向打字模式（从右到左） */
  reverseMode?: boolean;
  /** 每句打字完成时回调 */
  onSentenceComplete?: (sentence: string, index: number) => void;
}

export interface UseTypewriterResult {
  /** 当前已显示的文本 */
  displayedText: string;
  /** 当前正在打字的句子下标 */
  currentTextIndex: number;
  /** 是否处于删除阶段 */
  isDeleting: boolean;
  /** 是否正在打字中（用于光标隐藏判断） */
  isTyping: boolean;
  /** 是否已进入视口（startOnVisible=false 时恒为 true） */
  isVisible: boolean;
  /** 容器 ref，供消费方绑定到 DOM 以支持视口检测 */
  containerRef: RefObject<HTMLElement | null>;
  /** 是否检测到用户偏好减少动态效果 */
  prefersReducedMotion: boolean;
  /** 当前句的完整文本（用于 reduce motion 时直接显示） */
  currentSentence: string;
}

/** 检测系统级"减少动态效果"偏好 */
const readPrefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

export const useTypewriter = ({
  text,
  typingSpeed = 50,
  initialDelay = 0,
  pauseDuration = 2000,
  deletingSpeed = 30,
  loop = true,
  variableSpeed,
  startOnVisible = false,
  reverseMode = false,
  onSentenceComplete,
}: UseTypewriterOptions): UseTypewriterResult => {
  const [displayedText, setDisplayedText] = useState<string>('');
  const [currentCharIndex, setCurrentCharIndex] = useState<number>(0);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [currentTextIndex, setCurrentTextIndex] = useState<number>(0);
  const [isVisible, setIsVisible] = useState<boolean>(!startOnVisible);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    readPrefersReducedMotion,
  );

  const containerRef = useRef<HTMLElement | null>(null);
  // 回调用 ref 包裹，避免回调身份变化导致打字 effect 重启
  const onSentenceCompleteRef = useRef(onSentenceComplete);
  useEffect(() => {
    onSentenceCompleteRef.current = onSentenceComplete;
  }, [onSentenceComplete]);

  const textArray = useMemo<string[]>(
    () => (Array.isArray(text) ? text : [text]),
    [text],
  );

  const getRandomSpeed = useCallback((): number => {
    if (!variableSpeed) return typingSpeed;
    const { min, max } = variableSpeed;
    return Math.random() * (max - min) + min;
  }, [variableSpeed, typingSpeed]);

  // 监听 prefers-reduced-motion 变化（用户可能在运行时切换系统设置）
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    // 兼容旧版 Safari：addListener 已废弃但部分环境仍需回退
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, []);

  // 视口可见检测
  useEffect(() => {
    if (!startOnVisible || !containerRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setIsVisible(true);
        });
      },
      { threshold: 0.1 },
    );
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [startOnVisible]);

  const currentSentence = textArray[currentTextIndex] ?? '';

  // reduce motion：直接显示当前句完整文本，不逐字、不循环
  useEffect(() => {
    if (!prefersReducedMotion) return;
    setDisplayedText(currentSentence);
    setCurrentCharIndex(currentSentence.length);
    setIsDeleting(false);
  }, [prefersReducedMotion, currentSentence]);

  // 打字主循环
  useEffect(() => {
    if (!isVisible || prefersReducedMotion) return;

    let timeout: ReturnType<typeof setTimeout> | undefined;
    const currentText = textArray[currentTextIndex] ?? '';
    const processedText = reverseMode
      ? currentText.split('').reverse().join('')
      : currentText;

    const executeTypingAnimation = () => {
      if (isDeleting) {
        if (displayedText === '') {
          setIsDeleting(false);
          if (currentTextIndex === textArray.length - 1 && !loop) return;
          onSentenceCompleteRef.current?.(textArray[currentTextIndex], currentTextIndex);
          setCurrentTextIndex((prev) => (prev + 1) % textArray.length);
          setCurrentCharIndex(0);
          timeout = setTimeout(() => {}, pauseDuration);
        } else {
          timeout = setTimeout(() => {
            setDisplayedText((prev) => prev.slice(0, -1));
          }, deletingSpeed);
        }
      } else {
        if (currentCharIndex < processedText.length) {
          timeout = setTimeout(
            () => {
              setDisplayedText((prev) => prev + processedText[currentCharIndex]);
              setCurrentCharIndex((prev) => prev + 1);
            },
            variableSpeed ? getRandomSpeed() : typingSpeed,
          );
        } else if (textArray.length >= 1) {
          if (!loop && currentTextIndex === textArray.length - 1) return;
          timeout = setTimeout(() => {
            setIsDeleting(true);
          }, pauseDuration);
        }
      }
    };

    if (currentCharIndex === 0 && !isDeleting && displayedText === '') {
      timeout = setTimeout(executeTypingAnimation, initialDelay);
    } else {
      executeTypingAnimation();
    }

    return () => {
      if (timeout) clearTimeout(timeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentCharIndex,
    displayedText,
    isDeleting,
    typingSpeed,
    deletingSpeed,
    pauseDuration,
    textArray,
    currentTextIndex,
    loop,
    initialDelay,
    isVisible,
    reverseMode,
    variableSpeed,
    prefersReducedMotion,
    getRandomSpeed,
  ]);

  // isTyping：正在打字且未到句末
  const isTyping =
    !prefersReducedMotion &&
    !isDeleting &&
    currentCharIndex < currentSentence.length;

  return {
    displayedText,
    currentTextIndex,
    isDeleting,
    isTyping,
    isVisible,
    containerRef,
    prefersReducedMotion,
    currentSentence,
  };
};