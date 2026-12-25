import { useRef, useState, useEffect, Fragment } from 'react';
import Matter from 'matter-js';
import { sanitizeToPlainText } from '../../../utils/sanitize';
import './FallingText.css';

/**
 * FallingText —— 物理掉落文字组件
 *
 * 设计要点（保留原始 React Bits 全部动效逻辑）：
 * 1. 使用 matter-js 创建物理世界，为每个单词生成刚体，支持鼠标拖拽。
 * 2. 支持 auto/scroll/click/hover 四种触发方式。
 * 3. 支持高亮词、线框模式、重力、鼠标约束刚度等参数。
 * 4. 浅色主题适配：高亮色由原始 cyan 改为柔和青绿（经灰度调和），
 *    避免纯硬色；物理画布背景默认透明，与浅色背景自然融合。
 */

/** 触发掉落效果的方式 */
export type FallingTextTrigger = 'click' | 'hover' | 'auto' | 'scroll';

export interface FallingTextProps {
  /** 附加类名 */
  className?: string;
  /** 要显示并最终掉落的文本内容 */
  text?: string;
  /** 需要高亮的词或子串列表 */
  highlightWords?: string[];
  /** 高亮词的 CSS 类名 */
  highlightClass?: string;
  /** 触发掉落效果的方式 */
  trigger?: FallingTextTrigger;
  /** 物理画布背景色 */
  backgroundColor?: string;
  /** 是否以线框模式渲染物理刚体 */
  wireframes?: boolean;
  /** 垂直重力因子 */
  gravity?: number;
  /** 鼠标拖拽约束的刚度 */
  mouseConstraintStiffness?: number;
  /** 掉落前文字的字号 */
  fontSize?: string;
}

const FallingText = ({
  className = '',
  text = '',
  highlightWords = [],
  highlightClass = 'highlighted',
  trigger = 'auto',
  backgroundColor = 'transparent',
  wireframes = false,
  gravity = 1,
  mouseConstraintStiffness = 0.2,
  fontSize = '1rem',
}: FallingTextProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLDivElement | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);

  const [effectStarted, setEffectStarted] = useState<boolean>(false);

  // XSS 防护(P2-01):用 DOMPurify 清洗外部来源 text,移除所有 HTML 标签,仅保留文本内容。
  // 改用 React 受控渲染(word span 由 JSX map 生成,React 自动转义),不再使用 innerHTML 拼接。
  // 设计意图:即使 text 来自 API 或用户输入,<script>/<img onerror> 等也无法执行。
  const sanitizedText = sanitizeToPlainText(text);
  const words = sanitizedText.split(' ');

  // 根据触发方式决定何时启动掉落效果。
  useEffect(() => {
    if (trigger === 'auto') {
      setEffectStarted(true);
      return;
    }
    if (trigger === 'scroll' && containerRef.current) {
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            setEffectStarted(true);
            observer.disconnect();
          }
        },
        { threshold: 0.1 },
      );
      observer.observe(containerRef.current);
      return () => observer.disconnect();
    }
    return undefined;
  }, [trigger]);

  // 启动 matter-js 物理世界，并持续同步刚体位置到 DOM。
  useEffect(() => {
    if (!effectStarted) return;
    if (!containerRef.current || !textRef.current || !canvasContainerRef.current) return;

    const { Engine, Render, World, Bodies, Runner, Mouse, MouseConstraint } = Matter;

    const containerRect = containerRef.current.getBoundingClientRect();
    const width = containerRect.width;
    const height = containerRect.height;

    if (width <= 0 || height <= 0) {
      return;
    }

    const engine = Engine.create();
    engine.world.gravity.y = gravity;

    const render = Render.create({
      element: canvasContainerRef.current,
      engine,
      options: {
        width,
        height,
        background: backgroundColor,
        wireframes,
      },
    });

    const boundaryOptions = {
      isStatic: true,
      render: { fillStyle: 'transparent' },
    };
    const floor = Bodies.rectangle(width / 2, height + 25, width, 50, boundaryOptions);
    const leftWall = Bodies.rectangle(-25, height / 2, 50, height, boundaryOptions);
    const rightWall = Bodies.rectangle(width + 25, height / 2, 50, height, boundaryOptions);
    const ceiling = Bodies.rectangle(width / 2, -25, width, 50, boundaryOptions);

    const wordSpans = textRef.current.querySelectorAll<HTMLElement>('.word');
    const wordBodies = Array.from(wordSpans).map((elem) => {
      const rect = elem.getBoundingClientRect();

      const x = rect.left - containerRect.left + rect.width / 2;
      const y = rect.top - containerRect.top + rect.height / 2;

      const body = Bodies.rectangle(x, y, rect.width, rect.height, {
        render: { fillStyle: 'transparent' },
        restitution: 0.8,
        frictionAir: 0.01,
        friction: 0.2,
      });

      Matter.Body.setVelocity(body, {
        x: (Math.random() - 0.5) * 5,
        y: 0,
      });
      Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.05);
      return { elem, body };
    });

    wordBodies.forEach(({ elem, body }) => {
      elem.style.position = 'absolute';
      elem.style.left = `${body.position.x - body.bounds.max.x + body.bounds.min.x / 2}px`;
      elem.style.top = `${body.position.y - body.bounds.max.y + body.bounds.min.y / 2}px`;
      elem.style.transform = 'none';
    });

    const mouse = Mouse.create(containerRef.current);
    const mouseConstraint = MouseConstraint.create(engine, {
      mouse,
      constraint: {
        stiffness: mouseConstraintStiffness,
        render: { visible: false },
      },
    });
    render.mouse = mouse;

    World.add(engine.world, [
      floor,
      leftWall,
      rightWall,
      ceiling,
      mouseConstraint,
      ...wordBodies.map((wb) => wb.body),
    ]);

    const runner = Runner.create();
    Runner.run(runner, engine);
    Render.run(render);

    let rafId = 0;
    const updateLoop = () => {
      wordBodies.forEach(({ body, elem }) => {
        const { x, y } = body.position;
        elem.style.left = `${x}px`;
        elem.style.top = `${y}px`;
        elem.style.transform = `translate(-50%, -50%) rotate(${body.angle}rad)`;
      });
      Matter.Engine.update(engine);
      rafId = requestAnimationFrame(updateLoop);
    };
    updateLoop();

    return () => {
      cancelAnimationFrame(rafId);
      Render.stop(render);
      Runner.stop(runner);
      if (render.canvas && canvasContainerRef.current) {
        canvasContainerRef.current.removeChild(render.canvas);
      }
      World.clear(engine.world, false);
      Engine.clear(engine);
    };
  }, [effectStarted, gravity, wireframes, backgroundColor, mouseConstraintStiffness]);

  const handleTrigger = () => {
    if (!effectStarted && (trigger === 'click' || trigger === 'hover')) {
      setEffectStarted(true);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`falling-text-container ${className}`}
      onClick={trigger === 'click' ? handleTrigger : undefined}
      onMouseEnter={trigger === 'hover' ? handleTrigger : undefined}
      style={{
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <div
        ref={textRef}
        className="falling-text-target"
        style={{
          fontSize: fontSize,
          lineHeight: 1.4,
        }}
      >
        {words.map((word, idx) => {
          const isHighlighted = highlightWords.some((hw) => word.startsWith(hw));
          return (
            <Fragment key={`falling-word-${idx}`}>
              {idx > 0 && ' '}
              <span className={`word ${isHighlighted ? highlightClass : ''}`}>
                {word}
              </span>
            </Fragment>
          );
        })}
      </div>
      <div ref={canvasContainerRef} className="falling-text-canvas" />
    </div>
  );
};

export { FallingText };
export default FallingText;
