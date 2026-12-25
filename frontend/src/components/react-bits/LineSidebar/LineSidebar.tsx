import { useRef, useState, useCallback, useEffect, type CSSProperties } from 'react';
import './LineSidebar.css';

/**
 * LineSidebar —— 鼠标邻近响应的侧边线型导航
 *
 * 设计要点（保留原始 React Bits 全部动效逻辑）：
 * 1. 通过单个 rAF 循环以帧率无关的指数平滑驱动每个条目的 --effect（0..1）。
 * 2. 颜色、位移、缩放共用同一个连续动画值，避免 CSS transition 错位。
 * 3. 浅色主题适配：默认色值改为经过灰度调和的中性色与柔和强调色，
 *    遵循《界面设计规范.md》的纯硬色禁令。
 */

/** 距离到邻近强度的衰减曲线类型 */
type Falloff = 'linear' | 'smooth' | 'sharp';

/** 衰减曲线实现：将归一化距离 [0,1] 映射为邻近强度 [0,1] */
const FALLOFF_CURVES: Record<Falloff, (p: number) => number> = {
  linear: (p) => p,
  smooth: (p) => p * p * (3 - 2 * p),
  sharp: (p) => p * p * p,
};

const DEFAULT_ITEMS: string[] = [
  'Overview',
  'Components',
  'Animations',
  'Backgrounds',
  'Showcase',
  'Playground',
  'Templates',
  'Changelog',
  'Community',
  'Resources',
  'Documentation',
  'Support',
];

export interface LineSidebarProps {
  /** 渲染为侧边栏条目的标签列表 */
  items?: string[];
  /** 鼠标靠近时条目与标记线渐变趋近的强调色（默认柔和紫，已灰度调和） */
  accentColor?: string;
  /** 条目标签的静止色（浅色主题下使用次文字色） */
  textColor?: string;
  /** 前导标记线的静止色 */
  markerColor?: string;
  /** 是否在标签前显示零填充序号 */
  showIndex?: boolean;
  /** 是否显示标记线与中间短刻度 */
  showMarker?: boolean;
  /** 鼠标影响条目的垂直像素半径 */
  proximityRadius?: number;
  /** 完全邻近时标签水平位移的最大像素值 */
  maxShift?: number;
  /** 鼠标距离到邻近强度的映射曲线 */
  falloff?: Falloff;
  /** 标记线长度（px），中间刻度按比例缩放 */
  markerLength?: number;
  /** 标签与标记线之间的间距（px） */
  markerGap?: number;
  /** 中间刻度长度占 markerLength 的比例 */
  tickScale?: number;
  /** 为 true 时中间刻度也随邻近强度生长 */
  scaleTick?: boolean;
  /** 条目之间的垂直间距（px） */
  itemGap?: number;
  /** 标签字号（rem） */
  fontSize?: number;
  /** 邻近响应的过渡时长（ms），用于指数平滑时间常数 */
  smoothing?: number;
  /** 挂载时默认选中的条目索引，null 表示无选中 */
  defaultActive?: number | null;
  /**
   * 外部控制的激活索引。提供时（含 null）覆盖内部状态，用于路由同步等场景。
   * 传 undefined 时回退到内部状态（非受控模式，向后兼容）。
   * 注意：此属性不参与 rAF 动画逻辑，仅决定哪个条目被视为"激活"态。
   */
  activeIndex?: number | null;
  /** 点击条目时回调，点击后该条目变为激活态 */
  onItemClick?: (index: number, label: string) => void;
  /** 外层包装的附加类名 */
  className?: string;
}

/** 将 CSS 自定义属性集合断言为 React 可接受的样式类型 */
type CSSCustomProperties = CSSProperties & Record<string, string | number>;

const LineSidebar = ({
  items = DEFAULT_ITEMS,
  accentColor = '#7C6FB0',
  textColor = '#5C5C63',
  markerColor = '#8A8A92',
  showIndex = true,
  showMarker = true,
  proximityRadius = 100,
  maxShift = 30,
  falloff = 'smooth',
  markerLength = 60,
  markerGap = 0,
  tickScale = 0.5,
  scaleTick = true,
  itemGap = 20,
  fontSize = 1.1,
  smoothing = 100,
  defaultActive = null,
  activeIndex: controlledActiveIndex,
  onItemClick,
  className = '',
}: LineSidebarProps) => {
  const listRef = useRef<HTMLUListElement | null>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const targetsRef = useRef<number[]>([]);
  const currentRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef<number>(0);
  const activeRef = useRef<number | null>(defaultActive);
  const smoothingRef = useRef<number>(smoothing);
  const [internalActiveIndex, setInternalActiveIndex] = useState<number | null>(defaultActive);
  // 受控模式：外部传入 activeIndex 时覆盖内部状态；否则回退到内部状态
  const activeIndex =
    controlledActiveIndex !== undefined ? controlledActiveIndex : internalActiveIndex;

  activeRef.current = activeIndex;
  smoothingRef.current = smoothing;

  // 单一 rAF 循环：使用帧率无关的指数平滑将每个条目的 --effect 缓动至目标值，
  // 使颜色、位移与缩放同步运动，无需 CSS transition 即可避免错位。
  const runFrame = useCallback((now: number) => {
    const dt = Math.min((now - lastRef.current) / 1000, 0.05);
    lastRef.current = now;
    const tau = Math.max(smoothingRef.current, 1) / 1000;
    const k = 1 - Math.exp(-dt / tau);

    let moving = false;
    const itemEls = itemRefs.current;
    for (let i = 0; i < itemEls.length; i++) {
      const el = itemEls[i];
      if (!el) continue;
      const target = Math.max(targetsRef.current[i] || 0, activeRef.current === i ? 1 : 0);
      const cur = currentRef.current[i] || 0;
      const next = cur + (target - cur) * k;
      const settled = Math.abs(target - next) < 0.0015;
      const value = settled ? target : next;
      currentRef.current[i] = value;
      el.style.setProperty('--effect', value.toFixed(4));
      if (!settled) moving = true;
    }

    rafRef.current = moving ? requestAnimationFrame(runFrame) : null;
  }, []);

  const startLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    lastRef.current = performance.now();
    rafRef.current = requestAnimationFrame(runFrame);
  }, [runFrame]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLUListElement>) => {
      const list = listRef.current;
      if (!list) return;
      const rect = list.getBoundingClientRect();
      const pointerY = e.clientY - rect.top;
      const ease = FALLOFF_CURVES[falloff] ?? FALLOFF_CURVES.linear;
      const itemEls = itemRefs.current;
      for (let i = 0; i < itemEls.length; i++) {
        const el = itemEls[i];
        if (!el) continue;
        const center = el.offsetTop + el.offsetHeight / 2;
        const distance = Math.abs(pointerY - center);
        targetsRef.current[i] = ease(Math.max(0, 1 - distance / proximityRadius));
      }
      startLoop();
    },
    [falloff, proximityRadius, startLoop],
  );

  const handlePointerLeave = useCallback(() => {
    targetsRef.current = targetsRef.current.map(() => 0);
    startLoop();
  }, [startLoop]);

  const handleClick = useCallback(
    (index: number, label: string) => {
      setInternalActiveIndex(index);
      onItemClick?.(index, label);
    },
    [onItemClick],
  );

  useEffect(() => {
    startLoop();
  }, [activeIndex, startLoop]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  const rootStyle: CSSCustomProperties = {
    '--accent-color': accentColor,
    '--text-color': textColor,
    '--marker-color': markerColor,
    '--marker-length': `${markerLength}px`,
    '--marker-gap': `${markerGap}px`,
    '--tick-scale': tickScale,
    '--max-shift': `${maxShift}px`,
    '--item-gap': `${itemGap}px`,
    '--font-size': `${fontSize}rem`,
    '--smoothing': `${smoothing}ms`,
  };

  const rootClassName = `line-sidebar${showMarker ? ' line-sidebar--markers' : ''}${
    scaleTick ? ' line-sidebar--scale-tick' : ''
  }${className ? ` ${className}` : ''}`;

  return (
    <nav className={rootClassName} style={rootStyle}>
      <ul
        ref={listRef}
        className="line-sidebar__list"
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        {items.map((label, index) => (
          <li
            key={`${label}-${index}`}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            className="line-sidebar__item"
            aria-current={activeIndex === index ? 'true' : undefined}
            onClick={() => handleClick(index, label)}
          >
            {showMarker && <span className="line-sidebar__marker" aria-hidden="true" />}
            <span className="line-sidebar__label">
              {showIndex && (
                <span className="line-sidebar__index">{String(index + 1).padStart(2, '0')}</span>
              )}
              <span className="line-sidebar__text">{label}</span>
            </span>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export { LineSidebar };
export default LineSidebar;
