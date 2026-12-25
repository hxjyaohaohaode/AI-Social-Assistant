import { useState, useCallback } from 'react';
import { useSpriteStore } from '@/store/useSpriteStore';
import { generateConversationTitle } from '@/services/chat';
import { parseSchedule, createReminder } from '@/services/sprite-assistant';
import { CLEARED_MESSAGE, STORAGE_KEYS, safeReadJSON, safeWriteJSON, buildCapabilityPrompt } from './constants';
import { useChatTyping } from './useChatTyping';
import { useSendCooldown } from './useSendCooldown';
import { useChatIntent } from './useChatIntent';
import { useStepManager } from './useStepManager';
import { useHistoryCommand } from './useHistoryCommand';
import { useStreamAssistant } from './useStreamAssistant';
import { useTrustConfig } from './useTrustConfig';
import { useTrustRouter } from './useTrustRouter';
import { usePersonality } from './usePersonality';
import type { SpriteState } from './icons';
import type { RetryInfo, IntentRecognition, PendingAction, CapabilityItem, FeedbackPayload, ClarificationOption } from './types';

// Task 27：日程语句识别（与 useAssistantNotifications 本地解析模式对齐）
const SCHEDULE_TIME_REGEX = /(明天|后天|今天)?\s*\d{1,2}\s*[点时](\s*\d{1,2}\s*分?)?|\d+\s*(分钟|小时)后/;
const SCHEDULE_KEYWORD_REGEX = /提醒|通知|记得|别忘了/;

/**
 * Task 27：尝试通过后端 parseSchedule + createReminder 创建日程
 * 设计意图：优先走云端（持久化+跨设备），失败时返回 false 触发本地降级
 */
async function tryCreateScheduleViaBackend(text: string): Promise<boolean> {
  try {
    const parseRes = await parseSchedule(text);
    if (parseRes.code !== 0 || !parseRes.data) return false;
    const createRes = await createReminder(parseRes.data);
    return createRes.code === 0;
  } catch {
    return false;
  }
}

interface UseChatEngineOptions {
  onStateChange: (state: SpriteState) => void;
  onPushNotification?: () => void;
  onTryCreateSchedule?: (text: string) => boolean;
}

export const useChatEngine = ({ onStateChange, onPushNotification, onTryCreateSchedule }: UseChatEngineOptions) => {
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [retryInfo, setRetryInfo] = useState<RetryInfo>({ canRetry: false, lastUserContent: '' });
  const [currentIntent, setCurrentIntent] = useState<IntentRecognition | null>(null);
  const [currentClarification, setCurrentClarification] = useState<{ title: string; options: ClarificationOption[] } | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [selectedCapability, setSelectedCapability] = useState<{ item: CapabilityItem } | null>(null);
  const [learnedCount, setLearnedCount] = useState<number>(() => safeReadJSON<number>(STORAGE_KEYS.feedback, 0));

  // Task 23.2：人格状态管理（持久化 + 即时切换 systemPrompt）
  const { personalityType, personality, systemPrompt, setPersonality } = usePersonality();

  const addMessage = useSpriteStore((s) => s.addMessage);
  const updateLastAssistantMessage = useSpriteStore((s) => s.updateLastAssistantMessage);
  const clearMessages = useSpriteStore((s) => s.clearMessages);
  const updateConversationTitle = useSpriteStore((s) => s.updateConversationTitle);

  const { sendCooldown, startCooldown } = useSendCooldown();
  const { recognize } = useChatIntent();
  const { currentSteps, buildSteps, setSteps, advanceStep, clearSteps } = useStepManager();
  const { handleHistoryCommand } = useHistoryCommand();

  const typing = useChatTyping({
    updateLastAssistantMessage,
    onStateChange,
    onTypingComplete: (firstUserMsg: string, isNewConv: boolean) => {
      if (isNewConv && firstUserMsg) {
        void generateConversationTitle(firstUserMsg).then((title) => updateConversationTitle(title));
      }
      clearSteps();
      setCurrentIntent(null);
    },
    onTypingFailed: (firstUserMsg: string) => {
      setRetryInfo({ canRetry: true, lastUserContent: firstUserMsg });
      clearSteps();
      setCurrentIntent(null);
    },
  });

  const { streamAssistantCore, handleStop, handleRetry } = useStreamAssistant({
    typing,
    onStateChange,
    onPushNotification,
    retryInfo,
    setRetryInfo,
    isSending,
    setIsSending,
    startCooldown,
  });

  // 任务22：信任等级配置（从 localStorage 读取用户自定义配置）
  const { config: trustConfig } = useTrustConfig();

  /**
   * 任务22：执行能力项（full trust 直接调用 / 确认后调用均走此入口）
   *
   * 设计意图：
   * - 复用 handleSend 的核心流程，但不读取 inputValue，而是用 buildCapabilityPrompt 生成 prompt
   * - 同样走意图识别、步骤卡片、流式回复，保证体验一致
   */
  const executeCapability = useCallback(
    async (capability: CapabilityItem) => {
      const prompt = buildCapabilityPrompt(capability);
      setSelectedCapability({ item: capability });

      const intent = recognize(prompt);
      if (intent) {
        setCurrentIntent(intent);
        setSteps(buildSteps(intent));
      }

      const currentMessages = useSpriteStore.getState().messages;
      const isNewConv = currentMessages.length <= 1;

      typing.stopTyping();
      setInputValue('');
      setIsSending(true);

      addMessage({ role: 'user', content: prompt });
      setRetryInfo({ canRetry: false, lastUserContent: '' });
      startCooldown();

      setTimeout(() => advanceStep(1), 300);

      await streamAssistantCore(prompt, isNewConv);
    },
    [recognize, buildSteps, setSteps, typing, addMessage, setRetryInfo, startCooldown, advanceStep, streamAssistantCore],
  );

  // 任务22：信任路由三个等级的回调实现
  const trustRouter = useTrustRouter(trustConfig, {
    onFullTrust: (capability) => {
      // 完全信任：直接执行（查询类）
      void executeCapability(capability);
    },
    onPartialTrust: (capability) => {
      // 部分信任：展示执行计划待确认（创建/分析类）
      setPendingAction({
        actionId: 'cap-' + capability.id + '-' + Date.now(),
        type: 'capability',
        capability,
        description: '即将执行：' + capability.label + '，请确认意图',
        trustLevel: 'partial',
        actionKey: capability.id,
      });
    },
    onAlwaysConfirm: (capability) => {
      // 每次确认：展示完整操作详情待确认（操作类）
      setPendingAction({
        actionId: 'cap-' + capability.id + '-' + Date.now(),
        type: 'capability',
        capability,
        description: '即将执行操作：' + capability.label + '（操作类需每次确认）',
        trustLevel: 'always',
        actionKey: capability.id,
      });
    },
  });

  const handleCapabilitySelect = useCallback(
    (item: CapabilityItem) => {
      // 任务22：根据信任等级路由到不同处理流程
      trustRouter.route(item);
    },
    [trustRouter],
  );

  const handleFeedbackSubmit = useCallback((_payload: FeedbackPayload) => {
    const next = learnedCount + 1;
    setLearnedCount(next);
    safeWriteJSON(STORAGE_KEYS.feedback, next);
  }, [learnedCount]);

  const handleClarificationSelect = useCallback((option: ClarificationOption) => {
    setCurrentClarification(null);
    setInputValue(option.label);
  }, []);

  const handlePendingActionConfirm = useCallback(
    (action: PendingAction) => {
      setPendingAction(null);
      // 任务22：能力类待确认 → 确认后实际执行能力
      if (action.type === 'capability' && action.capability) {
        void executeCapability(action.capability);
        return;
      }
      // 其他类型（schedule/custom）：保留原有确认提示
      addMessage({ role: 'assistant', content: '已确认执行：' + action.description });
    },
    [addMessage, executeCapability],
  );

  const handlePendingActionCancel = useCallback(() => {
    setPendingAction(null);
  }, []);

  const handleSend = useCallback(async () => {
    const trimmed = inputValue.trim();
    if (!trimmed || isSending || sendCooldown > 0) return;

    if (trimmed.toLowerCase() === '/clear') {
      clearMessages();
      updateLastAssistantMessage(CLEARED_MESSAGE);
      setInputValue('');
      setRetryInfo({ canRetry: false, lastUserContent: '' });
      return;
    }
    if (trimmed.toLowerCase() === '/history') {
      addMessage({ role: 'user', content: trimmed });
      setInputValue('');
      handleHistoryCommand();
      return;
    }

    // Task 27：识别"明天9点提醒我..."等日程语句，优先调用后端，失败降级本地
    if (SCHEDULE_TIME_REGEX.test(trimmed) && SCHEDULE_KEYWORD_REGEX.test(trimmed)) {
      setIsSending(true);
      const backendOk = await tryCreateScheduleViaBackend(trimmed);
      if (backendOk) {
        addMessage({ role: 'user', content: trimmed });
        addMessage({ role: 'assistant', content: '已为您创建提醒（已同步云端），到时间会主动提醒您。' });
        setInputValue('');
        setIsSending(false);
        return;
      }
      // 后端不可用 → 降级到本地 localStorage 提醒
      if (onTryCreateSchedule?.(trimmed)) {
        addMessage({ role: 'user', content: trimmed });
        addMessage({ role: 'assistant', content: '已创建本地提醒（云端不可用已降级），到时间会提醒您。' });
        setInputValue('');
        setIsSending(false);
        return;
      }
      setIsSending(false);
      // 两者均无法解析 → 继续走正常对话流程
    }

    const intent = recognize(trimmed);
    if (intent) {
      setCurrentIntent(intent);
      setSteps(buildSteps(intent));
      if (intent.needsClarification && intent.clarificationOptions.length > 1) {
        setCurrentClarification({
          title: '我理解您想要进行以下操作，请选择具体类型：',
          options: intent.clarificationOptions.map((label, idx) => ({ id: 'opt-' + idx, label })),
        });
        addMessage({ role: 'user', content: trimmed });
        setInputValue('');
        return;
      }
    }

    const currentMessages = useSpriteStore.getState().messages;
    const isNewConv = currentMessages.length <= 1;

    typing.stopTyping();
    setInputValue('');
    setIsSending(true);
    setSelectedCapability(null);

    addMessage({ role: 'user', content: trimmed });
    setRetryInfo({ canRetry: false, lastUserContent: '' });
    startCooldown();

    setTimeout(() => advanceStep(1), 300);

    await streamAssistantCore(trimmed, isNewConv);
  }, [inputValue, isSending, sendCooldown, typing, clearMessages, updateLastAssistantMessage, addMessage, startCooldown, streamAssistantCore, recognize, buildSteps, setSteps, advanceStep, onTryCreateSchedule, handleHistoryCommand]);

  return {
    inputValue,
    setInputValue,
    isSending,
    displayedContent: typing.displayedContent,
    isTyping: typing.isTyping,
    sendCooldown,
    retryInfo,
    currentSteps,
    currentIntent,
    currentClarification,
    pendingAction,
    setPendingAction,
    selectedCapability,
    handleCapabilitySelect,
    learnedCount,
    handleFeedbackSubmit,
    handleClarificationSelect,
    handlePendingActionConfirm,
    handlePendingActionCancel,
    handleSend,
    handleStop,
    handleRetry,
    stopTyping: typing.stopTyping,
    // Task 23.2：人格状态
    personalityType,
    personality,
    systemPrompt,
    setPersonality,
  };
};