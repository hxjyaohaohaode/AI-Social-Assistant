import { useState, useRef, useCallback, useEffect } from 'react';
import type { MutableRefObject, Dispatch, SetStateAction } from 'react';
import { TYPING_SPEED, PUNCTUATION_CHARS, FAILED_MESSAGE } from './constants';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';
import type { SpriteState } from './icons';

/**
 * 打字机完成时的回调集合，由 useChatEngine 注入。
 * 这样 useChatTyping 不直接依赖 store 或业务逻辑，保持纯展示关注。
 */
export interface TypingCallbacks {
  /** 更新最后一条 assistant 消息内容 */
  updateLastAssistantMessage: (content: string) => void;
  /** 切换精灵状态 */
  onStateChange: (state: SpriteState) => void;
  /** 打字正常完成（有内容）时触发，用于生成对话标题 */
  onTypingComplete: (firstUserMsg: string, isNewConv: boolean) => void;
  /** 打字失败（无内容）时触发，用于设置重试信息 */
  onTypingFailed: (firstUserMsg: string) => void;
}

/** startTyping 参数：本次流式的首条用户消息与会话标识 */
interface StartTypingParams {
  firstUserMsg: string;
  isNewConv: boolean;
}

/** 打字机内部上下文：tick / finishTyping 的全部依赖，避免闭包陈旧 */
interface TickContext {
  callbacks: TypingCallbacks;
  setIsTyping: Dispatch<SetStateAction<boolean>>;
  setDisplayedContent: Dispatch<SetStateAction<string>>;
  fullContentRef: MutableRefObject<string>;
  displayIndexRef: MutableRefObject<number>;
  streamDoneRef: MutableRefObject<boolean>;
  stoppedRef: MutableRefObject<boolean>;
  timerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  prefersReducedMotion: boolean;
  firstUserMsg: string;
  isNewConv: boolean;
}

/** 打字结束：更新消息、触发状态变更与标题生成回调 */
const finishTyping = (ctx: TickContext): void => {
  ctx.setIsTyping(false);
  const final = ctx.fullContentRef.current;
  ctx.callbacks.updateLastAssistantMessage(final);
  if (final) {
    ctx.callbacks.onStateChange('complete');
    ctx.callbacks.onTypingComplete(ctx.firstUserMsg, ctx.isNewConv);
  } else {
    ctx.callbacks.onStateChange('failed');
    ctx.callbacks.updateLastAssistantMessage(FAILED_MESSAGE);
    ctx.callbacks.onTypingFailed(ctx.firstUserMsg);
  }
};

/** 单次 tick：推进显示进度，根据标点动态调整延迟，尊重 reduce motion */
const tick = (ctx: TickContext): void => {
  if (ctx.stoppedRef.current) return;
  const src = ctx.fullContentRef.current;
  const currentLen = src.length;
  const schedule = (delay: number): void => {
    ctx.timerRef.current = setTimeout(() => tick(ctx), delay);
  };

  // reduce motion：跳过逐字延迟，直接显示已到达的完整内容，仅低频轮询新内容
  if (ctx.prefersReducedMotion) {
    if (currentLen > 0) {
      ctx.displayIndexRef.current = currentLen;
      ctx.setDisplayedContent(src);
      ctx.callbacks.updateLastAssistantMessage(src);
    }
    if (ctx.streamDoneRef.current) { finishTyping(ctx); return; }
    schedule(80);
    return;
  }

  // 内容尚未到达或已追平：等待新内容或结束信号
  if (currentLen === 0 || ctx.displayIndexRef.current >= currentLen) {
    if (ctx.streamDoneRef.current) { finishTyping(ctx); return; }
    schedule(60);
    return;
  }

  // 正常逐字推进
  ctx.displayIndexRef.current += 1;
  const chunk = src.slice(0, ctx.displayIndexRef.current);
  ctx.setDisplayedContent(chunk);
  ctx.callbacks.updateLastAssistantMessage(chunk);

  const char = src[ctx.displayIndexRef.current - 1] || '';
  const delay = PUNCTUATION_CHARS.includes(char) ? TYPING_SPEED * 2.5 : TYPING_SPEED;
  schedule(delay);
};

/**
 * 打字机 Hook：管理流式回复的逐字显示。
 *
 * 暴露 fullContentRef / streamDoneRef 供流式请求层写入，
 * startTyping / stopTyping / haltTyping / resetTyping 控制生命周期。
 * 回调通过 ref 注入，避免闭包陈旧同时保持函数引用稳定。
 */
export const useChatTyping = (callbacks: TypingCallbacks) => {
  const [displayedContent, setDisplayedContent] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const displayIndexRef = useRef(0);
  const fullContentRef = useRef('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppedRef = useRef(false);
  const streamDoneRef = useRef(false);
  const firstUserMsgRef = useRef('');
  const isNewConvRef = useRef(false);
  const prefersReducedMotionRef = usePrefersReducedMotion();

  // 回调存入 ref，避免闭包陈旧；每次渲染同步最新值
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  /** 停止打字并保留已有内容：用于切换对话、关闭窗口等场景 */
  const stopTyping = useCallback((): void => {
    stoppedRef.current = true;
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    setIsTyping(false);
    const final = fullContentRef.current;
    setDisplayedContent(final);
    const cb = callbacksRef.current;
    cb.updateLastAssistantMessage(final);
    if (final) {
      cb.onStateChange('complete');
    } else {
      cb.onStateChange('failed');
      cb.updateLastAssistantMessage(FAILED_MESSAGE);
      cb.onTypingFailed(firstUserMsgRef.current);
    }
  }, []);

  /** 紧急停止：仅清理定时器与状态，不触发消息更新与状态变更。
   *  供流式请求 catch 块使用，避免与手动错误处理冲突。 */
  const haltTyping = useCallback((): void => {
    stoppedRef.current = true;
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    setIsTyping(false);
  }, []);

  /** 启动打字机：传入首条用户消息与会话标识，用于完成时生成标题 */
  const startTyping = useCallback((params: StartTypingParams): void => {
    stoppedRef.current = false;
    setIsTyping(true);
    displayIndexRef.current = 0;
    firstUserMsgRef.current = params.firstUserMsg;
    isNewConvRef.current = params.isNewConv;

    const ctx: TickContext = {
      callbacks: callbacksRef.current,
      setIsTyping,
      setDisplayedContent,
      fullContentRef,
      displayIndexRef,
      streamDoneRef,
      stoppedRef,
      timerRef,
      prefersReducedMotion: prefersReducedMotionRef.current,
      firstUserMsg: params.firstUserMsg,
      isNewConv: params.isNewConv,
    };
    timerRef.current = setTimeout(() => tick(ctx), 60);
  }, []);

  /** 重置打字机状态：清空显示内容与所有进度 ref */
  const resetTyping = useCallback((): void => {
    setDisplayedContent('');
    fullContentRef.current = '';
    displayIndexRef.current = 0;
    streamDoneRef.current = false;
  }, []);

  // 卸载时清理定时器
  useEffect(() => {
    return (): void => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return {
    displayedContent,
    isTyping,
    fullContentRef,
    streamDoneRef,
    startTyping,
    stopTyping,
    haltTyping,
    resetTyping,
  };
};
