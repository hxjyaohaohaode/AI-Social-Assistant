import React, { useState, useEffect, useRef } from 'react';

interface TypeWriterProps {
  text: string;
  speed?: number;
  delay?: number;
  /**
   * 流式模式：true 时直接显示 text 内容，不启动打字动画。
   * 用于接收后端 SSE 真实流式数据（外部每收到 chunk 即累加到 text）。
   * 设计意图：原打字动画是纯前端模拟，流式模式下数据本身已逐字到达，无需再动画。
   */
  streamMode?: boolean;
  /** 流式模式下的完成态：false 时显示光标表示仍在接收，true 时隐藏光标 */
  streaming?: boolean;
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'div' | 'span' | 'p' | 'section' | 'article' | 'header' | 'footer' | 'main' | 'nav';
  className?: string;
  style?: React.CSSProperties;
  onComplete?: () => void;
}

const TypeWriter: React.FC<TypeWriterProps> = ({
  text,
  speed = 30,
  delay = 0,
  streamMode = false,
  streaming = false,
  as: Tag = 'span',
  className,
  style,
  onComplete,
}) => {
  const [displayed, setDisplayed] = useState('');
  const [started, setStarted] = useState(false);
  const indexRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const handler = (e: MediaQueryListEvent) => { reducedMotionRef.current = e.matches; };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    const delayTimer = setTimeout(() => setStarted(true), delay);
    return () => clearTimeout(delayTimer);
  }, [delay]);

  // 流式模式：直接显示外部累加的 text，不启动打字定时器
  useEffect(() => {
    if (!streamMode) return;
    if (!started) return;
    setDisplayed(text);
    indexRef.current = text.length;
    if (text.length > 0 && !streaming) {
      onComplete?.();
    }
  }, [text, started, streamMode, streaming, onComplete]);

  useEffect(() => {
    if (streamMode) return;
    if (!started || !text) return;

    // 降级：减少动态效果时直接显示全文，无打字动画
    if (reducedMotionRef.current) {
      setDisplayed(text);
      indexRef.current = text.length;
      onComplete?.();
      return;
    }

    indexRef.current = 0;
    setDisplayed('');

    const tick = () => {
      indexRef.current += 1;
      if (indexRef.current <= text.length) {
        setDisplayed(text.slice(0, indexRef.current));
        const char = text[indexRef.current - 1];
        const charDelay = char === '\n' ? speed * 2 : '，。！？、；：'.includes(char) ? speed * 2.5 : speed;
        timerRef.current = setTimeout(tick, charDelay);
      } else {
        onComplete?.();
      }
    };

    timerRef.current = setTimeout(tick, speed);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [text, started, speed, onComplete, streamMode]);

  // 光标显示条件：
  // - 流式模式：streaming=true 时显示光标（仍在接收）
  // - 动画模式：未完成时显示光标
  const showCursor = streamMode
    ? streaming
    : (indexRef.current < text.length && indexRef.current > 0 && !reducedMotionRef.current);

  return (
    <Tag className={className} style={style}>
      {displayed}
      {showCursor && (
        <span className="tw-cursor" style={{
          display: 'inline',
          animation: 'tw-blink 0.7s var(--spring-medium) infinite',
          color: 'var(--ant-color-primary, #4A6FA5)',
          fontWeight: 'bold',
          marginLeft: 1,
        }}>▎</span>
      )}
    </Tag>
  );
};

export default TypeWriter;
