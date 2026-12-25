import React from 'react';
import type { ChatMessage } from '@/store/useSpriteStore';
import StepCard from './StepCard';
import FeedbackButtons from './FeedbackButtons';
import AutoReviewCard from './AutoReviewCard';
import type {
  AssistantStep,
  FeedbackType,
  ClarificationOption,
  IntentRecognition,
  PendingAction,
} from './types';

/**
 * 消息列表（任务4/9/12/13/15/16/17）
 *
 * 设计意图：
 * - 任务4：消息气泡无边框（用户主色 8% 透明度，助手透明）
 * - 任务9：内联状态机步骤卡片
 * - 任务12：意图识别指示
 * - 任务13：多轮对话澄清卡片
 * - 任务15：待确认操作行
 * - 任务16：每条助手回复附反馈按钮
 *
 * 最后一条 assistant 消息在打字中时使用 displayedContent 替代 msg.content
 */
interface ChatMessageListProps {
  messages: ChatMessage[];
  displayedContent: string;
  isTyping: boolean;
  isSending: boolean;
  renderMarkdown: (text: string) => string;
  messagesEndRef: React.RefObject<HTMLDivElement>;
  // 任务9：当前执行步骤
  currentSteps: AssistantStep[];
  // 任务12：当前意图识别
  currentIntent: IntentRecognition | null;
  // 任务13：当前澄清
  currentClarification: { title: string; options: ClarificationOption[] } | null;
  // 任务15：待确认操作
  pendingAction: PendingAction | null;
  // 任务16：反馈提交回调
  onFeedbackSubmit: (payload: {
    messageId: number;
    type: FeedbackType;
    comment?: string;
    userContent: string;
    assistantContent: string;
    timestamp: number;
  }) => void;
  // 任务13：澄清选择回调
  onClarificationSelect: (option: ClarificationOption) => void;
  // 任务15：待确认操作回调
  onPendingActionConfirm: (action: PendingAction) => void;
  onPendingActionCancel: () => void;
}

const ChatMessageList: React.FC<ChatMessageListProps> = ({
  messages,
  displayedContent,
  isTyping,
  isSending,
  renderMarkdown,
  messagesEndRef,
  currentSteps,
  currentIntent,
  currentClarification,
  pendingAction,
  onFeedbackSubmit,
  onClarificationSelect,
  onPendingActionConfirm,
  onPendingActionCancel,
}) => {
  const lastMsgIdx = messages.length - 1;
  // 找到最近一条 user 消息内容，用于反馈上报
  const lastUserContent =
    [...messages].reverse().find((m) => m.role === 'user')?.content || '';

  return (
    <div className="sprite-chat-messages">
      {messages.map((msg, idx) => {
        const isLastAssistant = idx === lastMsgIdx && msg.role === 'assistant';
        const displayed = isLastAssistant && isTyping ? displayedContent : msg.content;

        return (
          <div key={idx} className={`sprite-message sprite-message-${msg.role}`}>
            {msg.role === 'assistant' ? (
              <div className="sprite-message-content">
                {displayed ? (
                  <div
                    className="sprite-markdown-body"
                    // P2-01 豁免:renderMarkdown 内部已用 DOMPurify.sanitize 清洗 marked.parse 输出(见 useMarkdownRenderer.ts),
                    // 移除所有恶意脚本/事件处理器,合法 HTML 标签保留。markdown 富文本渲染无法用纯 React 受控渲染替代。
                    // eslint-disable-next-line no-restricted-syntax
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(displayed) }}
                  />
                ) : isLastAssistant && isSending ? (
                  <span className="sprite-cursor">▊</span>
                ) : null}
                {isLastAssistant && isTyping && displayed && (
                  <span className="sprite-cursor">▊</span>
                )}
                {/* Task 26：消息携带审片报告元数据时插入审片卡片 */}
                {msg.metadata?.reviewReport && !isTyping && (
                  <AutoReviewCard report={msg.metadata.reviewReport} />
                )}
              </div>
            ) : (
              <div className="sprite-message-content">{msg.content}</div>
            )}

            {/* 任务16：助手消息（非打字中、有内容）附反馈按钮 */}
            {msg.role === 'assistant' && msg.content && !isTyping && (
              <FeedbackButtons
                messageIndex={idx}
                userContent={lastUserContent}
                assistantContent={msg.content}
                onSubmit={onFeedbackSubmit}
              />
            )}
          </div>
        );
      })}

      {/* 任务12：意图识别指示（发送后、回复前） */}
      {isSending && currentIntent && !currentSteps.length && (
        <div className="sprite-intent-indicator" role="status" aria-live="polite">
          <span>意图识别</span>
          <span className="sprite-intent-arrow">→</span>
          <span>{currentIntent.subLabel}</span>
          <span className="sprite-intent-arrow">→</span>
          <span>正在调用</span>
          <span className="sprite-intent-loading" />
        </div>
      )}

      {/* 任务9：状态机步骤卡片 */}
      {currentSteps.length > 0 && <StepCard steps={currentSteps} />}

      {/* 任务15：待确认操作 */}
      {pendingAction && (
        <div className="sprite-pending-action" role="alertdialog" aria-label="待确认操作">
          <span>{pendingAction.description}</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className="sprite-pending-action-btn is-cancel"
              onClick={onPendingActionCancel}
            >
              取消
            </button>
            <button
              type="button"
              className="sprite-pending-action-btn"
              onClick={() => onPendingActionConfirm(pendingAction)}
            >
              确认
            </button>
          </div>
        </div>
      )}

      {/* 任务13：澄清卡片 */}
      {currentClarification && (
        <div className="sprite-clarification-card">
          <div className="sprite-clarification-title">{currentClarification.title}</div>
          <div className="sprite-clarification-list">
            {currentClarification.options.map((opt) => (
              <div
                key={opt.id}
                className="sprite-clarification-option"
                onClick={() => onClarificationSelect(opt)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onClarificationSelect(opt);
                  }
                }}
              >
                <span>{opt.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
};

export default ChatMessageList;
