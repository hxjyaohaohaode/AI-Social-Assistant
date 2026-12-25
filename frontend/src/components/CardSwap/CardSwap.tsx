import React, { Children, forwardRef, isValidElement, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import gsap from 'gsap';
import './CardSwap.css';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
    customClass?: string;
}

export const Card = forwardRef<HTMLDivElement, CardProps>(({ customClass, className, ...rest }, ref) => (
    <div
        ref={ref}
        {...rest}
        className={`card-swap-card ${customClass ?? ''} ${className ?? ''}`.trim()}
    />
));
Card.displayName = 'Card';

export interface CardSwapProps {
    /** 卡片宽度，默认 500 */
    width?: number | string;
    /** 卡片高度，默认 400 */
    height?: number | string;
    /** 卡片之间的 X 轴间距，默认 60 */
    cardDistance?: number;
    /** 卡片之间的 Y 轴间距，默认 70 */
    verticalDistance?: number;
    /** 卡片交换间隔（毫秒），默认 5000 */
    delay?: number;
    /** 是否悬停暂停，默认 false */
    pauseOnHover?: boolean;
    /** 卡片点击回调 */
    onCardClick?: (idx: number) => void;
    /** 上下边缘倾斜角度，默认 6 */
    skewAmount?: number;
    /** 动画缓动类型，默认 'elastic' */
    easing?: 'linear' | 'elastic';
    /** 卡片内容（Card 组件数组） */
    children: React.ReactNode;
    /** 额外类名 */
    className?: string;
}

interface Slot {
    x: number;
    y: number;
    z: number;
    zIndex: number;
}

const makeSlot = (i: number, distX: number, distY: number, total: number): Slot => ({
    x: i * distX,
    y: -i * distY,
    z: -i * distX * 1.5,
    zIndex: total - i,
});

const placeNow = (el: HTMLElement | null, slot: Slot, skew: number) => {
    if (!el) return;
    gsap.set(el, {
        x: slot.x,
        y: slot.y,
        z: slot.z,
        xPercent: -50,
        yPercent: -50,
        skewY: skew,
        transformOrigin: 'center center',
        zIndex: slot.zIndex,
        force3D: true,
    });
};

/**
 * 卡片堆叠交换组件
 *
 * 基于 GSAP 的 3D 卡片堆叠动画，卡片定时轮转交换位置。
 * 改造点：
 * - 卡片背景色从 #000（纯黑）改为 #FAF9F7（近白），遵守纯硬色禁令
 * - 卡片边框从 #fff（纯白）改为 rgba(209,208,204,0.3)（透明灰）
 * - 尊重 prefers-reduced-motion，降级为无动画的静态堆叠
 *
 * 设计规范引用：
 * - 4.7 质感选用决策矩阵：卡片使用纸张质感
 * - 6.2 Spring 物理动画：使用 elastic.out 缓动
 */
const CardSwap: React.FC<CardSwapProps> = ({
    width = 500,
    height = 400,
    cardDistance = 60,
    verticalDistance = 70,
    delay = 5000,
    pauseOnHover = false,
    onCardClick,
    skewAmount = 6,
    easing = 'elastic',
    children,
    className = '',
}) => {
    const config =
        easing === 'elastic'
            ? {
                ease: 'elastic.out(0.6,0.9)',
                durDrop: 2,
                durMove: 2,
                durReturn: 2,
                promoteOverlap: 0.9,
                returnDelay: 0.05,
            }
            : {
                ease: 'power1.inOut',
                durDrop: 0.8,
                durMove: 0.8,
                durReturn: 0.8,
                promoteOverlap: 0.45,
                returnDelay: 0.2,
            };

    const childArr = useMemo(() => Children.toArray(children), [children]);
    const refs = useMemo(
        () => childArr.map(() => React.createRef<HTMLDivElement>()),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [childArr.length],
    );

    const order = useRef<number[]>(Array.from({ length: childArr.length }, (_, i) => i));
    const tlRef = useRef<gsap.core.Timeline | null>(null);
    const intervalRef = useRef<number>(0);
    const containerRef = useRef<HTMLDivElement>(null);
    const reducedMotionRef = useRef(false);

    useEffect(() => {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        reducedMotionRef.current = mq.matches;
    }, []);

    useEffect(() => {
        const total = refs.length;
        refs.forEach((r, i) => placeNow(r.current, makeSlot(i, cardDistance, verticalDistance, total), skewAmount));

        if (reducedMotionRef.current) {
            // 降级：不启动交换动画
            return;
        }

        const swap = () => {
            if (order.current.length < 2) return;

            const [front, ...rest] = order.current;
            const elFront = refs[front].current;
            if (!elFront) return;

            const tl = gsap.timeline();
            tlRef.current = tl;

            tl.to(elFront, {
                y: '+=500',
                duration: config.durDrop,
                ease: config.ease,
            });

            tl.addLabel('promote', `-=${config.durDrop * config.promoteOverlap}`);
            rest.forEach((idx, i) => {
                const el = refs[idx].current;
                if (!el) return;
                const slot = makeSlot(i, cardDistance, verticalDistance, refs.length);
                tl.set(el, { zIndex: slot.zIndex }, 'promote');
                tl.to(
                    el,
                    {
                        x: slot.x,
                        y: slot.y,
                        z: slot.z,
                        duration: config.durMove,
                        ease: config.ease,
                    },
                    `promote+=${i * 0.15}`,
                );
            });

            const backSlot = makeSlot(refs.length - 1, cardDistance, verticalDistance, refs.length);
            tl.addLabel('return', `promote+=${config.durMove * config.returnDelay}`);
            tl.call(
                () => {
                    gsap.set(elFront, { zIndex: backSlot.zIndex });
                },
                undefined,
                'return',
            );
            tl.to(
                elFront,
                {
                    x: backSlot.x,
                    y: backSlot.y,
                    z: backSlot.z,
                    duration: config.durReturn,
                    ease: config.ease,
                },
                'return',
            );

            tl.call(() => {
                order.current = [...rest, front];
            });
        };

        swap();
        intervalRef.current = window.setInterval(swap, delay);

        if (pauseOnHover && containerRef.current) {
            const node = containerRef.current;
            const pause = () => {
                tlRef.current?.pause();
                clearInterval(intervalRef.current);
            };
            const resume = () => {
                tlRef.current?.play();
                intervalRef.current = window.setInterval(swap, delay);
            };
            node.addEventListener('mouseenter', pause);
            node.addEventListener('mouseleave', resume);
            return () => {
                node.removeEventListener('mouseenter', pause);
                node.removeEventListener('mouseleave', resume);
                clearInterval(intervalRef.current);
            };
        }
        return () => clearInterval(intervalRef.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cardDistance, verticalDistance, delay, pauseOnHover, skewAmount, easing]);

    const rendered = childArr.map((child, i) => {
        if (!isValidElement(child)) return child;
        const childProps = child.props as { style?: CSSProperties; onClick?: React.MouseEventHandler };
        return (
            <div
                key={i}
                ref={refs[i]}
                style={{
                    width,
                    height,
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    ...(childProps.style ?? {}),
                }}
                onClick={(e) => {
                    childProps.onClick?.(e);
                    onCardClick?.(i);
                }}
            >
                {child}
            </div>
        );
    });

    return (
        <div ref={containerRef} className={`card-swap-container ${className}`} style={{ width, height }}>
            {rendered}
        </div>
    );
};

export default CardSwap;
export { CardSwap };
