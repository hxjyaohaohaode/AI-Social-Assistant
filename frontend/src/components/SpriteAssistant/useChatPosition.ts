import { useCallback } from 'react';
import {
  CHAT_WIDTH,
  CHAT_HEIGHT,
  CHAT_WIDTH_MIN,
  CHAT_WIDTH_MAX,
  CHAT_HEIGHT_MIN,
  SPRITE_SIZE,
  GAP,
} from './constants';

interface SpritePosition {
  x: number;
  y: number;
}

/**
 * 计算聊天窗在视口中的固定位置（任务1 配套）
 *
 * 设计意图：
 * - 精灵球始终吸附右侧，聊天窗固定从精灵左侧展开
 * - 自适应尺寸（任务8）：桌面 320-420px 宽，最小高度 320px，最大 70vh
 * - 边界裁剪确保聊天窗始终完全可见
 */
export const useChatPosition = (
  spritePosition: SpritePosition,
  // isOnRight 始终为 true，保留参数以兼容外部接口
  _isOnRight: boolean,
): (() => { left: number; top: number; width: number; height: number }) => {
  return useCallback(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // 任务8：自适应尺寸
    // 宽度：在 [CHAT_WIDTH_MIN, CHAT_WIDTH_MAX] 之间，默认 CHAT_WIDTH
    // 高度：在 [CHAT_HEIGHT_MIN, 70vh] 之间，默认 CHAT_HEIGHT
    const maxWidth = Math.min(CHAT_WIDTH_MAX, vw - SPRITE_SIZE - GAP - 24);
    const width = Math.max(CHAT_WIDTH_MIN, Math.min(CHAT_WIDTH, maxWidth));
    const maxHeight = Math.floor(vh * 0.7);
    const height = Math.max(CHAT_HEIGHT_MIN, Math.min(CHAT_HEIGHT, maxHeight));

    // 始终从精灵左侧展开（任务1）
    let left = spritePosition.x - SPRITE_SIZE / 2 - width - GAP;
    let top = spritePosition.y - height / 2;

    // 边界裁剪：保留 10px 安全边距
    if (top < 10) top = 10;
    if (top + height > vh - 10) top = vh - height - 10;
    // 如果左侧空间不足（窄屏），允许聊天窗左边缘贴到 10px
    if (left < 10) left = 10;

    return { left, top, width, height };
  }, [spritePosition]);
};
