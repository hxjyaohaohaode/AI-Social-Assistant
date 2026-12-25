import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Sparkles } from 'lucide-react';
import SpriteChat from './SpriteChat';
import type { SpriteState } from './icons';
import {
  SPRITE_SIZE,
  SPRITE_MOBILE_SIZE,
  SNAP_RIGHT_MARGIN,
} from './constants';
import './index.less';

// SpriteState 类型统一使用 icons 模块的定义，重新导出以保持对外类型出口
export type { SpriteState };

const CHAT_OPEN_KEY = 'sprite-chat-open';

function loadChatOpen(): boolean {
  try {
    return localStorage.getItem(CHAT_OPEN_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveChatOpen(open: boolean): void {
  try {
    localStorage.setItem(CHAT_OPEN_KEY, open ? 'true' : 'false');
  } catch {
    // ignore
  }
}

/**
 * 系统助手主组件（任务1/2/7/8）
 *
 * 设计意图：
 * - 拖拽松手后强制吸附到屏幕右侧（任务1）
 * - 精灵球采用黏土拟态质感（任务2，规范 4.4 Claymorphism）
 * - 关键节点情感微动效（任务7：思考/生成/完成/失败/空闲）
 * - 自适应尺寸（任务8）
 *
 * 弃用决策记录：曾试用的 Three.js 玻璃球组件已删除（0 引用死代码，
 * 全局缺陷清剿任务 2），本组件改为 SVG 图标 + 黏土质感
 * 以避免玻璃质感（用户反馈"容易坏"）
 */
const SpriteAssistant: React.FC = () => {
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const [spriteState, setSpriteState] = useState<SpriteState>('dormant');
  const [isChatOpen, setIsChatOpen] = useState(loadChatOpen);
  const [isHovered, setIsHovered] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  // position.x 始终为右侧吸附位置；拖拽过程中临时变更，松手后回归
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [positionReady, setPositionReady] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [notificationCount, setNotificationCount] = useState(0);
  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0, moved: false });
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handlePathChange = () => setCurrentPath(window.location.pathname);
    window.addEventListener('popstate', handlePathChange);
    const originalPushState = window.history.pushState;
    window.history.pushState = function (...args) {
      originalPushState.apply(window.history, args);
      handlePathChange();
    };
    const originalReplaceState = window.history.replaceState;
    window.history.replaceState = function (...args) {
      originalReplaceState.apply(window.history, args);
      handlePathChange();
    };
    return () => {
      window.removeEventListener('popstate', handlePathChange);
      window.history.pushState = originalPushState;
      window.history.replaceState = originalReplaceState;
    };
  }, []);

  const isLoginPage = currentPath === '/login';

  const getSize = useCallback(() => (isMobile ? SPRITE_MOBILE_SIZE : SPRITE_SIZE), [isMobile]);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // 初始位置：屏幕右侧垂直 70%
  useEffect(() => {
    const size = getSize();
    setPosition({ x: window.innerWidth - size / 2 - SNAP_RIGHT_MARGIN, y: window.innerHeight * 0.7 });
    setPositionReady(true);
  }, [getSize]);

  /**
   * 任务1：强制吸附右侧
   * 不再按屏幕中点判断左右，松手后 always 回到右侧
   */
  const snapToRight = useCallback((currentY: number): { x: number; y: number } => {
    const size = isMobile ? SPRITE_MOBILE_SIZE : SPRITE_SIZE;
    const half = size / 2;
    const x = window.innerWidth - half - SNAP_RIGHT_MARGIN;
    // y 保留用户拖拽位置，仅做边界裁剪
    const minY = half + 40;
    const maxY = window.innerHeight - half - 16;
    const y = Math.max(minY, Math.min(maxY, currentY));
    return { x, y };
  }, [isMobile]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      setIsDragging(true);
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        posX: position.x,
        posY: position.y,
        moved: false,
      };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [position],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        dragStartRef.current.moved = true;
      }
      const size = isMobile ? SPRITE_MOBILE_SIZE : SPRITE_SIZE;
      const half = size / 2;
      const newX = Math.max(half, Math.min(window.innerWidth - half, dragStartRef.current.posX + dx));
      const newY = Math.max(half + 40, Math.min(window.innerHeight - half - 16, dragStartRef.current.posY + dy));
      setPosition({ x: newX, y: newY });
    },
    [isDragging, isMobile],
  );

  const handlePointerUp = useCallback(() => {
    if (!isDragging) return;
    setIsDragging(false);
    if (!dragStartRef.current.moved) {
      // 单击：打开聊天窗
      setIsChatOpen(true);
      setSpriteState('standby');
      setNotificationCount(0);
    } else {
      // 拖拽结束：强制吸附右侧（任务1）
      setPosition((prev) => snapToRight(prev.y));
    }
  }, [isDragging, snapToRight]);

  const handleMouseEnter = useCallback(() => {
    if (isDragging) return;
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setIsHovered(true);
    if (!isChatOpen) setSpriteState('standby');
  }, [isChatOpen, isDragging]);

  const handleMouseLeave = useCallback(() => {
    if (isDragging) return;
    hoverTimerRef.current = setTimeout(() => {
      setIsHovered(false);
      if (!isChatOpen) setSpriteState('dormant');
    }, 500);
  }, [isChatOpen, isDragging]);

  const handleClose = useCallback(() => {
    setIsChatOpen(false);
    setSpriteState('dormant');
  }, []);

  const handleStateChange = useCallback((state: SpriteState) => {
    setSpriteState(state);
  }, []);

  /**
   * 任务14：通知徽章更新入口
   * 由子组件通过 ref 调用，累加未读数并触发精灵球震动
   */
  const pushNotification = useCallback(() => {
    setNotificationCount((c) => c + 1);
    setSpriteState('failed');
    revealTimerRef.current = setTimeout(() => {
      setSpriteState((s) => (s === 'failed' ? 'dormant' : s));
    }, 600);
  }, []);

  useEffect(() => {
    saveChatOpen(isChatOpen);
    if (isChatOpen && spriteState === 'dormant') {
      setSpriteState('standby');
    }
  }, [isChatOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isChatOpen) handleClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isChatOpen, handleClose]);

  // 清理所有遗留定时器
  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
    };
  }, []);

  if (isLoginPage || !positionReady) return null;

  const isVisible = isHovered || isChatOpen;
  const size = isMobile ? SPRITE_MOBILE_SIZE : SPRITE_SIZE;
  const halfSize = size / 2;

  return (
    <div
      className={`sprite-assistant ${isMobile ? 'sprite-mobile' : ''} ${isDragging ? 'sprite-dragging' : ''}`}
      data-state={spriteState}
      style={{
        zIndex: 9999,
        left: position.x - halfSize,
        top: position.y - halfSize,
      }}
    >
      {isVisible && !isChatOpen && !isDragging && (
        <div className="sprite-tooltip sprite-tooltip-left">
          <span>需要帮助？</span>
        </div>
      )}

      {/* 任务2：黏土质感精灵球 */}
      <button
        type="button"
        className={`sprite-ball ${isVisible ? 'sprite-ball-visible' : 'sprite-ball-hidden'} sprite-ball-${spriteState}`}
        data-state={spriteState}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        aria-label={isChatOpen ? '关闭智能助手' : '打开智能助手'}
        tabIndex={0}
        style={{ touchAction: 'none' }}
      >
        {/* 任务7：情感微动效 - 思考态省略号 */}
        {spriteState === 'thinking' && <span className="sprite-ball-dots" aria-hidden="true" />}
        {/* 任务7：完成态对勾 */}
        {spriteState === 'complete' && <span className="sprite-ball-check" aria-hidden="true" />}
        {/* 主图标：禁止 Emoji，使用 lucide-react SVG */}
        <Sparkles size={isMobile ? 22 : 26} className="sprite-ball-icon" strokeWidth={1.75} />
        {/* 任务14：通知徽章 */}
        {notificationCount > 0 && !isChatOpen && (
          <span className="sprite-ball-badge" aria-label={`${notificationCount}条未读通知`}>
            {notificationCount > 9 ? '9+' : notificationCount}
          </span>
        )}
      </button>

      {isChatOpen && (
        <SpriteChat
          isMobile={isMobile}
          spriteState={spriteState}
          onStateChange={handleStateChange}
          onClose={handleClose}
          isOnRight
          spritePosition={position}
          onPushNotification={pushNotification}
        />
      )}
      <div id="sprite-dropdown-portal" />
    </div>
  );
};

export default SpriteAssistant;
