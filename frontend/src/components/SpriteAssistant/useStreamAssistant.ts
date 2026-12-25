import { useRef, useCallback, useEffect } from 'react';
import { useSpriteStore } from '@/store/useSpriteStore';
import { sendMessage } from '@/services/chat';
import { MAX_RETRY_COUNT, FALLBACK_MESSAGE } from './constants';
import { useChatTyping } from './useChatTyping';
import type { SpriteState } from './icons';
import type { RetryInfo } from './types';

/** 流式助手 Hook 依赖的外部状态与回调 */
interface UseStreamAssistantOptions {
  typing: ReturnType<typeof useChatTyping>;
  onStateChange: (state: SpriteState) => void;
  /** 任务14：失败时触发外部精灵球震动+徽章 */
  onPushNotification?: () => void;
  retryInfo: RetryInfo;
  setRetryInfo: (info: RetryInfo) => void;
  isSending: boolean;
  setIsSending: (v: boolean) => void;
  startCooldown: () => void;
}

/**
 * 流式发送控制 Hook（从 useChatEngine 拆分）
 *
 * 封装：
 * - streamAssistantCore：核心流式发送逻辑，支持失败自动重试 + 降级本地知识库（任务18）
 * - handleStop：中止当前请求
 * - handleRetry：手动重试上一条失败消息
 * - 卸载清理：中止未完成请求并停止打字
 */
export const useStreamAssistant = ({
  typing,
  onStateChange,
  onPushNotification,
  retryInfo,
  setRetryInfo,
  isSending,
  setIsSending,
  startCooldown,
}: UseStreamAssistantOptions) => {
  const addMessage = useSpriteStore((s) => s.addMessage);
  const updateLastAssistantMessage = useSpriteStore((s) => s.updateLastAssistantMessage);
  const removeLastAssistantMessage = useSpriteStore((s) => s.removeLastAssistantMessage);

  const abortControllerRef = useRef<AbortController | null>(null);
  const retryCountRef = useRef(0);

  /** 核心流式发送（任务18：3 次失败后降级本地知识库） */
  const streamAssistantCore = useCallback(
    async (userContent: string, isNewConv: boolean): Promise<void> => {
      setIsSending(true);
      typing.resetTyping();

      onStateChange('thinking');
      const currentMessages = useSpriteStore.getState().messages;
      const chatMessages = currentMessages.filter((m) => m.role !== 'system').slice(-40);

      addMessage({ role: 'assistant', content: '' });
      onStateChange('generating');
      typing.startTyping({ firstUserMsg: userContent, isNewConv });

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        await sendMessage(
          chatMessages,
          (chunk: string) => {
            typing.fullContentRef.current = chunk;
          },
          controller.signal,
        );
        typing.streamDoneRef.current = true;
        retryCountRef.current = 0;
      } catch (error) {
        typing.streamDoneRef.current = true;
        typing.haltTyping();
        if (error instanceof Error && error.name === 'AbortError') {
          const final = typing.fullContentRef.current;
          updateLastAssistantMessage(final);
          if (final) {
            onStateChange('complete');
          } else {
            onStateChange('failed');
            setRetryInfo({ canRetry: true, lastUserContent: userContent });
          }
        } else {
          // 任务18：自动重试降级
          retryCountRef.current += 1;
          if (retryCountRef.current < MAX_RETRY_COUNT) {
            setTimeout(() => {
              void streamAssistantCore(userContent, false);
            }, 500);
            return;
          }
          // 达到上限：降级到本地知识库模式
          onStateChange('failed');
          const final = typing.fullContentRef.current;
          const errMsg = final || FALLBACK_MESSAGE;
          updateLastAssistantMessage(errMsg);
          setRetryInfo({ canRetry: true, lastUserContent: userContent });
          onPushNotification?.();
        }
      } finally {
        setIsSending(false);
        abortControllerRef.current = null;
      }
    },
    [
      typing,
      addMessage,
      updateLastAssistantMessage,
      onStateChange,
      onPushNotification,
      setRetryInfo,
      setIsSending,
    ],
  );

  /** 中止当前请求 */
  const handleStop = useCallback((): void => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    typing.stopTyping();
  }, [typing]);

  /** 任务18：手动重试 */
  const handleRetry = useCallback((): void => {
    if (!retryInfo.canRetry || !retryInfo.lastUserContent || isSending) return;
    removeLastAssistantMessage();
    typing.stopTyping();
    setIsSending(true);
    typing.resetTyping();
    setRetryInfo({ canRetry: false, lastUserContent: '' });
    startCooldown();
    void streamAssistantCore(retryInfo.lastUserContent, false);
  }, [
    retryInfo,
    isSending,
    removeLastAssistantMessage,
    typing,
    startCooldown,
    streamAssistantCore,
    setIsSending,
    setRetryInfo,
  ]);

  // 卸载清理
  useEffect(() => {
    return (): void => {
      typing.stopTyping();
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [typing.stopTyping]);

  return { streamAssistantCore, handleStop, handleRetry };
};
