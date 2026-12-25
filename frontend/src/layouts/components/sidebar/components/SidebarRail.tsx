/**
 * SidebarRail —— 侧边栏右侧拖拽 Rail
 *
 * 设计依据：任务清单任务6 + 界面设计规范 6.3 微交互
 * - 拖拽调整展开态宽度（72-360px）
 * - 双击 Rail 切换折叠/展开
 * - 拖拽时显示当前位置指示器
 * - 拖拽释放后宽度持久化到 localStorage（由父级 Hook 处理）
 *
 * 交互状态：
 * - 默认态：极细 2px 宽，半透明
 * - 悬停态：变粗 4px，主色高亮
 * - 拖拽态：变粗 4px，主色实色 + 显示宽度指示器
 *
 * 性能：仅 pointermove 事件，使用 setPointerCapture 保证拖拽不丢失
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';

interface SidebarRailProps {
    /** 当前展开宽度（px） */
    width: number;
    /** 拖拽开始回调 */
    onDragStart: () => void;
    /** 拖拽中回调（传入新宽度） */
    onDragMove: (width: number) => void;
    /** 拖拽结束回调 */
    onDragEnd: () => void;
    /** 双击切换折叠/展开 */
    onDoubleClick: () => void;
    /** 是否折叠态（折叠态不显示 Rail） */
    collapsed: boolean;
}

const SidebarRail: React.FC<SidebarRailProps> = ({
    width,
    onDragStart,
    onDragMove,
    onDragEnd,
    onDoubleClick,
    collapsed,
}) => {
    const [dragging, setDragging] = useState(false);
    const startXRef = useRef(0);
    const startWidthRef = useRef(0);
    const railRef = useRef<HTMLDivElement | null>(null);

    const handlePointerDown = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (collapsed) return;
            e.preventDefault();
            setDragging(true);
            startXRef.current = e.clientX;
            startWidthRef.current = width;
            onDragStart();
            // 捕获指针，确保拖拽过程不丢失事件
            if (railRef.current) {
                railRef.current.setPointerCapture(e.pointerId);
            }
        },
        [collapsed, width, onDragStart],
    );

    const handlePointerMove = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (!dragging) return;
            const delta = e.clientX - startXRef.current;
            const newWidth = startWidthRef.current + delta;
            onDragMove(newWidth);
        },
        [dragging, onDragMove],
    );

    const handlePointerUp = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (!dragging) return;
            setDragging(false);
            onDragEnd();
            if (railRef.current) {
                try {
                    railRef.current.releasePointerCapture(e.pointerId);
                } catch {
                    // 静默处理：指针 ID 可能已被释放
                }
            }
        },
        [dragging, onDragEnd],
    );

    // 拖拽期间禁止文本选择（全局样式优化）
    useEffect(() => {
        if (dragging) {
            document.body.style.userSelect = 'none';
            document.body.style.cursor = 'col-resize';
        } else {
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
        }
        return () => {
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
        };
    }, [dragging]);

    if (collapsed) return null;

    return (
        <div
            ref={railRef}
            className={`sb-rail${dragging ? ' sb-rail--dragging' : ''}`}
            role="separator"
            aria-orientation="vertical"
            aria-label="拖拽调整侧边栏宽度（双击切换折叠）"
            aria-valuenow={Math.round(width)}
            tabIndex={0}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDoubleClick={onDoubleClick}
        >
            {/* 拖拽宽度指示器 */}
            {dragging && (
                <div className="sb-rail__indicator" role="status">
                    {Math.round(width)}px
                </div>
            )}
        </div>
    );
};

export default SidebarRail;
