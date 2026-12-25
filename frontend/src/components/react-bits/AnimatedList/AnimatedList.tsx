import { useRef, useState, useEffect, useCallback, type ReactNode } from 'react';
import { motion, useInView } from 'motion/react';
import './AnimatedList.css';

/**
 * AnimatedList —— 滚动驱动的逐项入场动画列表
 *
 * 设计要点（保留原始 React Bits 全部动效逻辑）：
 * 1. 每个条目通过 useInView 在进入视口时执行 scale/opacity 入场动画。
 * 2. 支持键盘方向键/Tab/Enter 导航，并自动滚动选中项到可视区。
 * 3. 顶部/底部渐变遮罩随滚动位置动态透明度变化。
 * 4. 浅色主题适配：滚动条、条目背景、文字色、渐变全部改为浅色近白色阶，
 *    遵循《界面设计规范.md》纯硬色禁令与近白色阶要求。
 *
 * Bug 修复（相对原始 React Bits）：
 * - 入场动画由 duration 改为 Spring 物理曲线（规范 6.2：禁止线性 ease-in-out）。
 * - items 类型由 string[] 扩展为 ReactNode[]，支持富文本/自定义节点。
 * - 新增 renderItem 自定义渲染回调，支持分组标题等异构条目。
 * - <p> 标签改为 <div>，以支持块级 ReactNode 子内容。
 */

const DEFAULT_ITEMS: ReactNode[] = [
  'Item 1',
  'Item 2',
  'Item 3',
  'Item 4',
  'Item 5',
  'Item 6',
  'Item 7',
  'Item 8',
  'Item 9',
  'Item 10',
  'Item 11',
  'Item 12',
  'Item 13',
  'Item 14',
  'Item 15',
];

interface AnimatedItemProps {
  children: ReactNode;
  delay?: number;
  index: number;
  onMouseEnter?: (index: number) => void;
  onClick?: (index: number) => void;
}

/** 单个动画条目：进入视口时执行 scale/opacity 入场（Spring 物理曲线） */
const AnimatedItem = ({ children, delay = 0, index, onMouseEnter, onClick }: AnimatedItemProps) => {
  const ref = useRef<HTMLDivElement | null>(null);
  // motion v12 中 triggerOnce 已更名为 once；once:false 表示每次进入视口都重新触发，
  // 与原始 React Bits 的 triggerOnce:false 行为一致。
  const inView = useInView(ref, { amount: 0.5, once: false });
  return (
    <motion.div
      ref={ref}
      data-index={index}
      onMouseEnter={() => onMouseEnter?.(index)}
      onClick={() => onClick?.(index)}
      initial={{ scale: 0.7, opacity: 0 }}
      animate={inView ? { scale: 1, opacity: 1 } : { scale: 0.7, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 25, delay }}
      style={{ marginBottom: '1rem', cursor: 'pointer' }}
    >
      {children}
    </motion.div>
  );
};

export interface AnimatedListProps {
  /** 要展示的列表项数组（支持 ReactNode，便于富文本/自定义节点） */
  items?: ReactNode[];
  /** 选中条目时回调，接收条目内容与索引 */
  onItemSelect?: (item: ReactNode, index: number) => void;
  /** 是否显示顶部/底部渐变遮罩 */
  showGradients?: boolean;
  /** 是否启用键盘方向键/Tab/Enter 导航 */
  enableArrowNavigation?: boolean;
  /** 主容器附加类名 */
  className?: string;
  /** 每个条目的附加类名 */
  itemClassName?: string;
  /** 是否显示自定义滚动条 */
  displayScrollbar?: boolean;
  /** 初始选中索引，-1 表示无选中 */
  initialSelectedIndex?: number;
  /**
   * 自定义条目渲染回调。
   * 若提供，则替代默认的 `<div className="item">` 渲染，
   * 消费方可在回调内根据 index/isSelected 自行控制样式，
   * 适用于分组标题、异构条目等场景。
   */
  renderItem?: (item: ReactNode, index: number, isSelected: boolean) => ReactNode;
}

const AnimatedList = ({
  items = DEFAULT_ITEMS,
  onItemSelect,
  showGradients = true,
  enableArrowNavigation = true,
  className = '',
  itemClassName = '',
  displayScrollbar = true,
  initialSelectedIndex = -1,
  renderItem,
}: AnimatedListProps) => {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(initialSelectedIndex);
  const [keyboardNav, setKeyboardNav] = useState<boolean>(false);
  const [topGradientOpacity, setTopGradientOpacity] = useState<number>(0);
  const [bottomGradientOpacity, setBottomGradientOpacity] = useState<number>(1);

  const handleItemMouseEnter = useCallback((index: number) => {
    setSelectedIndex(index);
  }, []);

  const handleItemClick = useCallback(
    (index: number) => {
      setSelectedIndex(index);
      if (onItemSelect) {
        onItemSelect(items[index], index);
      }
    },
    [onItemSelect, items],
  );

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    setTopGradientOpacity(Math.min(scrollTop / 50, 1));
    const bottomDistance = scrollHeight - (scrollTop + clientHeight);
    setBottomGradientOpacity(scrollHeight <= clientHeight ? 0 : Math.min(bottomDistance / 50, 1));
  }, []);

  useEffect(() => {
    if (!enableArrowNavigation) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        setKeyboardNav(true);
        setSelectedIndex((prev) => Math.min(prev + 1, items.length - 1));
      } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
        e.preventDefault();
        setKeyboardNav(true);
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
      } else if (e.key === 'Enter') {
        if (selectedIndex >= 0 && selectedIndex < items.length) {
          e.preventDefault();
          if (onItemSelect) {
            onItemSelect(items[selectedIndex], selectedIndex);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [items, selectedIndex, onItemSelect, enableArrowNavigation]);

  useEffect(() => {
    if (!keyboardNav || selectedIndex < 0 || !listRef.current) return;
    const container = listRef.current;
    const selectedItem = container.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`);
    if (selectedItem) {
      const extraMargin = 50;
      const containerScrollTop = container.scrollTop;
      const containerHeight = container.clientHeight;
      const itemTop = selectedItem.offsetTop;
      const itemBottom = itemTop + selectedItem.offsetHeight;
      if (itemTop < containerScrollTop + extraMargin) {
        container.scrollTo({ top: itemTop - extraMargin, behavior: 'smooth' });
      } else if (itemBottom > containerScrollTop + containerHeight - extraMargin) {
        container.scrollTo({
          top: itemBottom - containerHeight + extraMargin,
          behavior: 'smooth',
        });
      }
    }
    setKeyboardNav(false);
  }, [selectedIndex, keyboardNav]);

  return (
    <div className={`scroll-list-container ${className}`}>
      <div
        ref={listRef}
        className={`scroll-list ${!displayScrollbar ? 'no-scrollbar' : ''}`}
        onScroll={handleScroll}
      >
        {items.map((item, index) => (
          <AnimatedItem
            key={index}
            delay={0.1}
            index={index}
            onMouseEnter={handleItemMouseEnter}
            onClick={handleItemClick}
          >
            {renderItem ? (
              renderItem(item, index, selectedIndex === index)
            ) : (
              <div className={`item ${selectedIndex === index ? 'selected' : ''} ${itemClassName}`}>
                <div className="item-text">{item}</div>
              </div>
            )}
          </AnimatedItem>
        ))}
      </div>
      {showGradients && (
        <>
          <div className="top-gradient" style={{ opacity: topGradientOpacity }} />
          <div className="bottom-gradient" style={{ opacity: bottomGradientOpacity }} />
        </>
      )}
    </div>
  );
};

export { AnimatedList };
export default AnimatedList;
