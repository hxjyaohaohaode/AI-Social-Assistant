import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  motion,
  useMotionValue,
  useTransform,
  type MotionValue,
  type PanInfo,
  type Transition,
} from 'motion/react';
import { Circle, Code, FileText, Layers, Layout } from 'lucide-react';
import './Carousel.less';

/**
 * Carousel —— 拖拽轮播（源文档 31 TS 化 + 浅色化）
 *
 * 与源码的差异：
 * 1. 图标由 react-icons 全部替换为 lucide-react（项目依赖统一）。
 * 2. autoplay 默认 false（源默认即 false，本组件保持）、round 默认 false。
 * 3. 深色样式（#1B1722 底 / #555 边 / 白字）全部改为浅色宪法色板：
 *    近白微渐变卡面、透明边框、深石墨文字、主色指示器。
 * 4. 保留源组件全部交互：拖拽切换（速度阈值 500）、循环克隆跳变、
 *    指示器点击、autoplay + pauseOnHover。
 */

export interface CarouselItem {
  id: number | string;
  title: string;
  description: string;
  icon?: ReactNode;
}

export interface CarouselProps {
  /** 轮播条目，icon 缺省时头部区不渲染图标容器 */
  items?: CarouselItem[];
  /** 容器总宽（px），默认 300 */
  baseWidth?: number;
  /** 自动轮播，默认 false（规范：动效由用户意图驱动优先） */
  autoplay?: boolean;
  /** 自动轮播间隔（毫秒），默认 3000 */
  autoplayDelay?: number;
  /** 悬停暂停自动轮播，默认 false */
  pauseOnHover?: boolean;
  /** 是否无缝循环（首尾克隆 + 跳变），默认 false */
  loop?: boolean;
  /** 圆形模式（1:1 圆形容器与卡面），默认 false */
  round?: boolean;
  /** 附加类名 */
  className?: string;
}

const DRAG_BUFFER = 0;
const VELOCITY_THRESHOLD = 500;
const GAP = 16;
const SPRING_OPTIONS: Transition = { type: 'spring', stiffness: 300, damping: 30 };

const DEFAULT_ITEMS: CarouselItem[] = [
  {
    title: '文本动画',
    description: '为你的项目提供流畅的文本动效。',
    id: 1,
    icon: <FileText size={16} className="bits-carousel__icon" />,
  },
  {
    title: '动画',
    description: '丝滑的交互动画集合。',
    id: 2,
    icon: <Circle size={16} className="bits-carousel__icon" />,
  },
  {
    title: '组件',
    description: '可复用的高质量组件。',
    id: 3,
    icon: <Layers size={16} className="bits-carousel__icon" />,
  },
  {
    title: '背景',
    description: '精致的背景与纹理。',
    id: 4,
    icon: <Layout size={16} className="bits-carousel__icon" />,
  },
  {
    title: '通用 UI',
    description: '更多通用 UI 组件筹备中。',
    id: 5,
    icon: <Code size={16} className="bits-carousel__icon" />,
  },
];

const CarouselCard = ({
  item,
  index,
  itemWidth,
  round,
  trackItemOffset,
  x,
  transition,
}: {
  item: CarouselItem;
  index: number;
  itemWidth: number;
  round: boolean;
  trackItemOffset: number;
  x: MotionValue<number>;
  transition: Transition;
}) => {
  const range = [
    -(index + 1) * trackItemOffset,
    -index * trackItemOffset,
    -(index - 1) * trackItemOffset,
  ];
  const outputRange = [90, 0, -90];
  const rotateY = useTransform(x, range, outputRange, { clamp: false });

  return (
    <motion.div
      className={`bits-carousel__item ${round ? 'round' : ''}`}
      style={{
        width: itemWidth,
        height: round ? itemWidth : '100%',
        rotateY,
        ...(round && { borderRadius: '50%' }),
      }}
      transition={transition}
    >
      <div className={`bits-carousel__item-header ${round ? 'round' : ''}`}>
        {item.icon && <span className="bits-carousel__icon-container">{item.icon}</span>}
      </div>
      <div className="bits-carousel__item-content">
        <div className="bits-carousel__item-title">{item.title}</div>
        <p className="bits-carousel__item-description">{item.description}</p>
      </div>
    </motion.div>
  );
};

const Carousel = ({
  items = DEFAULT_ITEMS,
  baseWidth = 300,
  autoplay = false,
  autoplayDelay = 3000,
  pauseOnHover = false,
  loop = false,
  round = false,
  className = '',
}: CarouselProps) => {
  const containerPadding = 16;
  const itemWidth = baseWidth - containerPadding * 2;
  const trackItemOffset = itemWidth + GAP;

  const itemsForRender = useMemo<CarouselItem[]>(() => {
    if (!loop) return items;
    if (items.length === 0) return [];
    return [items[items.length - 1], ...items, items[0]];
  }, [items, loop]);

  const [position, setPosition] = useState<number>(loop ? 1 : 0);
  const x = useMotionValue(0);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [isJumping, setIsJumping] = useState<boolean>(false);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pauseOnHover || !containerRef.current) return;
    const container = containerRef.current;
    const handleMouseEnter = (): void => setIsHovered(true);
    const handleMouseLeave = (): void => setIsHovered(false);
    container.addEventListener('mouseenter', handleMouseEnter);
    container.addEventListener('mouseleave', handleMouseLeave);
    return () => {
      container.removeEventListener('mouseenter', handleMouseEnter);
      container.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [pauseOnHover]);

  useEffect(() => {
    if (!autoplay || itemsForRender.length <= 1) return;
    if (pauseOnHover && isHovered) return;
    const timer = setInterval(() => {
      setPosition((prev) => Math.min(prev + 1, itemsForRender.length - 1));
    }, autoplayDelay);
    return () => clearInterval(timer);
  }, [autoplay, autoplayDelay, isHovered, pauseOnHover, itemsForRender.length]);

  useEffect(() => {
    const startingPosition = loop ? 1 : 0;
    setPosition(startingPosition);
    x.set(-startingPosition * trackItemOffset);
  }, [items.length, loop, trackItemOffset, x]);

  useEffect(() => {
    if (!loop && position > itemsForRender.length - 1) {
      setPosition(Math.max(0, itemsForRender.length - 1));
    }
  }, [itemsForRender.length, loop, position]);

  const effectiveTransition: Transition = isJumping ? { duration: 0 } : SPRING_OPTIONS;

  const handleAnimationComplete = (): void => {
    if (!loop || itemsForRender.length <= 1) {
      setIsAnimating(false);
      return;
    }
    const lastCloneIndex = itemsForRender.length - 1;

    if (position === lastCloneIndex) {
      setIsJumping(true);
      const target = 1;
      setPosition(target);
      x.set(-target * trackItemOffset);
      requestAnimationFrame(() => {
        setIsJumping(false);
        setIsAnimating(false);
      });
      return;
    }

    if (position === 0) {
      setIsJumping(true);
      const target = items.length;
      setPosition(target);
      x.set(-target * trackItemOffset);
      requestAnimationFrame(() => {
        setIsJumping(false);
        setIsAnimating(false);
      });
      return;
    }

    setIsAnimating(false);
  };

  const handleDragEnd = (_: unknown, info: PanInfo): void => {
    const { offset, velocity } = info;
    const direction =
      offset.x < -DRAG_BUFFER || velocity.x < -VELOCITY_THRESHOLD
        ? 1
        : offset.x > DRAG_BUFFER || velocity.x > VELOCITY_THRESHOLD
          ? -1
          : 0;
    if (direction === 0) return;
    setPosition((prev) => {
      const next = prev + direction;
      const max = itemsForRender.length - 1;
      return Math.max(0, Math.min(next, max));
    });
  };

  const dragProps = loop
    ? {}
    : {
        dragConstraints: {
          left: -trackItemOffset * Math.max(itemsForRender.length - 1, 0),
          right: 0,
        },
      };

  const activeIndex =
    items.length === 0
      ? 0
      : loop
        ? (position - 1 + items.length) % items.length
        : Math.min(position, items.length - 1);

  return (
    <div
      ref={containerRef}
      className={`bits-carousel ${round ? 'round' : ''} ${className}`}
      style={{
        width: `${baseWidth}px`,
        ...(round && { height: `${baseWidth}px`, borderRadius: '50%' }),
      }}
    >
      <motion.div
        className="bits-carousel__track"
        drag={isAnimating ? false : 'x'}
        {...dragProps}
        style={{
          width: itemWidth,
          gap: `${GAP}px`,
          perspective: 1000,
          perspectiveOrigin: `${position * trackItemOffset + itemWidth / 2}px 50%`,
          x,
        }}
        onDragEnd={handleDragEnd}
        animate={{ x: -(position * trackItemOffset) }}
        transition={effectiveTransition}
        onAnimationComplete={handleAnimationComplete}
        onAnimationStart={() => setIsAnimating(true)}
      >
        {itemsForRender.map((item, index) => (
          <CarouselCard
            key={`${item?.id ?? index}-${index}`}
            item={item}
            index={index}
            itemWidth={itemWidth}
            round={round}
            trackItemOffset={trackItemOffset}
            x={x}
            transition={effectiveTransition}
          />
        ))}
      </motion.div>
      <div className={`bits-carousel__indicators-container ${round ? 'round' : ''}`}>
        <div className="bits-carousel__indicators">
          {items.map((item, index) => (
            <motion.button
              type="button"
              key={item.id ?? index}
              className={`bits-carousel__indicator ${activeIndex === index ? 'active' : 'inactive'}`}
              aria-label={`切换到第 ${index + 1} 项`}
              aria-current={activeIndex === index}
              animate={{ scale: activeIndex === index ? 1.2 : 1 }}
              onClick={() => setPosition(loop ? index + 1 : index)}
              transition={{ type: 'spring', stiffness: 400, damping: 25 }}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export { Carousel };
export default Carousel;
