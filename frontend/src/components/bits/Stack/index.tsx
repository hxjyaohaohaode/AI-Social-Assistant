import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type PanInfo,
} from 'motion/react';
import './Stack.less';

/**
 * Stack —— 拖拽卡牌堆叠（自研：47 份源文档中无独立 Stack 源码）
 *
 * 按 motion 官方拖拽卡堆叠范式实现：
 * 1. 顶卡可沿 x 轴拖拽（dragConstraints 0/0 + dragElastic），
 *    松手超阈值（位移 90px / 速度 500px·s⁻¹）即置后（sendToBack），
 *    否则按 spring（stiffness 260 / damping 20，可配）弹回原位。
 * 2. 其余卡按层级静态偏移（y 递减 + scale 递减 + zIndex 递减），
 *    顺序变化时以同一 spring 参数动画重排。
 * 3. randomRotation：每卡初始化固定随机微旋转（±6°），增加"手摆卡牌"质感。
 * 4. mobileClickOnly（默认 true）：粗指针（触屏）设备点击顶卡即置后——
 *    避免拖拽与页面滚动手势冲突；细指针（鼠标）设备仅拖拽。
 *    置 false 时所有设备点击均可置后。
 * 5. reduce-motion：spring 重排降级为瞬时切换。
 */

export interface StackCardData {
  /** 卡片唯一标识 */
  id: string;
  /** 卡片内容 */
  content: ReactNode;
}

export interface StackSpringConfig {
  stiffness: number;
  damping: number;
}

export interface StackProps {
  /** 卡牌数据（数组首项为初始顶卡） */
  items: StackCardData[];
  /** 顶卡被置后时回调（参数为被置后的卡 id） */
  onSendToBack?: (id: string) => void;
  /** 是否启用随机微旋转，默认 true */
  randomRotation?: boolean;
  /** 拖拽回弹与重排的 spring 参数，默认 { stiffness: 260, damping: 20 } */
  springConfig?: StackSpringConfig;
  /** 仅移动端（粗指针）点击置后，默认 true */
  mobileClickOnly?: boolean;
  /** 卡片宽度（px），默认 280 */
  cardWidth?: number;
  /** 卡片高度（px），默认 360 */
  cardHeight?: number;
  /** 附加类名 */
  className?: string;
}

const SEND_BACK_OFFSET = 90;
const SEND_BACK_VELOCITY = 500;
const MAX_ROTATION_DEG = 6;

const isCoarsePointer = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

const StackCard = ({
  card,
  index,
  total,
  isTop,
  rotation,
  springConfig,
  cardWidth,
  cardHeight,
  reducedMotion,
  onDragEnd,
  onClick,
}: {
  card: StackCardData;
  index: number;
  total: number;
  isTop: boolean;
  rotation: number;
  springConfig: StackSpringConfig;
  cardWidth: number;
  cardHeight: number;
  reducedMotion: boolean;
  onDragEnd: (_: unknown, info: PanInfo) => void;
  onClick?: () => void;
}) => {
  const x = useMotionValue(0);
  // 拖拽倾斜反馈：随 x 位移在 [rotation-8°, rotation+8°] 间倾斜
  const rotate = useTransform(x, [-160, 160], [rotation - 8, rotation + 8]);
  const transition = reducedMotion
    ? { duration: 0 }
    : { type: 'spring' as const, ...springConfig };

  return (
    <motion.div
      className={`bits-stack__card ${isTop ? 'is-top' : ''}`}
      style={{
        zIndex: total - index,
        width: cardWidth,
        height: cardHeight,
        ...(isTop ? { x, rotate } : {}),
      }}
      drag={isTop ? 'x' : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.7}
      onDragEnd={isTop ? onDragEnd : undefined}
      onClick={onClick}
      animate={
        isTop
          ? undefined
          : { y: -index * 14, scale: 1 - index * 0.04, rotate: rotation, transition }
      }
      initial={false}
    >
      {card.content}
    </motion.div>
  );
};

const Stack = ({
  items,
  onSendToBack,
  randomRotation = true,
  springConfig = { stiffness: 260, damping: 20 },
  mobileClickOnly = true,
  cardWidth = 280,
  cardHeight = 360,
  className = '',
}: StackProps) => {
  const prefersReducedMotion = useReducedMotion() === true;
  const coarsePointerRef = useRef<boolean>(isCoarsePointer());
  const [order, setOrder] = useState<string[]>(() => items.map((item) => item.id));

  // items 变化时同步顺序：保留仍在场卡片的相对顺序，新增卡片追加到堆底
  const itemIds = items.map((item) => item.id).join(',');
  useEffect(() => {
    setOrder((prev) => {
      const kept = prev.filter((id) => items.some((item) => item.id === id));
      const added = items.filter((item) => !kept.includes(item.id)).map((item) => item.id);
      return kept.length + added.length === 0 ? prev : [...kept, ...added];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemIds]);

  // 随机微旋转：按 id 稳定映射（顺序重排时旋转角不跳变）
  const rotationsRef = useRef<Map<string, number>>(new Map());
  const rotationOf = useCallback(
    (id: string): number => {
      if (!randomRotation) return 0;
      let deg = rotationsRef.current.get(id);
      if (deg === undefined) {
        deg = Math.random() * MAX_ROTATION_DEG * 2 - MAX_ROTATION_DEG;
        rotationsRef.current.set(id, deg);
      }
      return deg;
    },
    [randomRotation],
  );

  const sendToBack = useCallback((): void => {
    setOrder((prev) => {
      if (prev.length < 2) return prev;
      const [front, ...rest] = prev;
      onSendToBack?.(front);
      return [...rest, front];
    });
  }, [onSendToBack]);

  const handleDragEnd = useCallback(
    (_: unknown, info: PanInfo): void => {
      const { offset, velocity } = info;
      if (
        Math.abs(offset.x) > SEND_BACK_OFFSET ||
        Math.abs(velocity.x) > SEND_BACK_VELOCITY
      ) {
        sendToBack();
      }
    },
    [sendToBack],
  );

  const handleClick = useCallback((): void => {
    if (mobileClickOnly && !coarsePointerRef.current) return;
    sendToBack();
  }, [mobileClickOnly, sendToBack]);

  const itemsById = useMemo(() => {
    const map = new Map<string, StackCardData>();
    items.forEach((item) => map.set(item.id, item));
    return map;
  }, [items]);

  return (
    <div className={`bits-stack ${className}`}>
      {order.map((id, index) => {
        const card = itemsById.get(id);
        if (!card) return null;
        return (
          <StackCard
            key={id}
            card={card}
            index={index}
            total={order.length}
            isTop={index === 0}
            rotation={rotationOf(id)}
            springConfig={springConfig}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            reducedMotion={prefersReducedMotion}
            onDragEnd={handleDragEnd}
            onClick={index === 0 ? handleClick : undefined}
          />
        );
      })}
    </div>
  );
};

export { Stack };
export default Stack;
