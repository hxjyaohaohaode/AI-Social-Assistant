import React, { useState, useRef, useCallback } from 'react';
import { Send, Square, Mic, Paperclip, ImagePlus, X, Brain } from 'lucide-react';
import type { InputAttachment } from './types';

/**
 * 输入栏（任务5/6/11）
 *
 * 设计意图：
 * - 透明边框输入框（规范 7.1）：透明背景 + 1px 透明边框，聚焦变主色
 * - 工具栏浮动无边框（任务6）：图标按钮透明，悬停极轻微背景
 * - 多模态输入（任务11）：语音/图片粘贴/文件上传
 * - 发送按钮：黏土质感（与精灵球一致）
 *
 * 状态互斥：发送/停止共用同一位置，防抖倒计时显示秒数
 */
interface ChatInputBarProps {
  inputValue: string;
  onInputChange: (value: string) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  isSending: boolean;
  isTyping: boolean;
  sendCooldown: number;
  onSend: () => void;
  onStop: () => void;
  /** 附件变化回调 */
  onAttachmentsChange?: (attachments: InputAttachment[]) => void;
  /** Task 25: 切换记忆面板显隐 */
  onToggleMemoryPanel?: () => void;
  /** Task 25: 记忆面板是否已显示（用于按钮高亮） */
  isMemoryPanelOpen?: boolean;
}

const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024; // 5MB

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

const ChatInputBar: React.FC<ChatInputBarProps> = ({
  inputValue,
  onInputChange,
  onKeyDown,
  isSending,
  isTyping,
  sendCooldown,
  onSend,
  onStop,
  onAttachmentsChange,
  onToggleMemoryPanel,
  isMemoryPanelOpen,
}) => {
  const [attachments, setAttachments] = useState<InputAttachment[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const isBusy = isSending || isTyping;

  const updateAttachments = useCallback(
    (next: InputAttachment[]) => {
      setAttachments(next);
      onAttachmentsChange?.(next);
    },
    [onAttachmentsChange],
  );

  const addFiles = useCallback(
    (files: FileList | File[], type: 'image' | 'file') => {
      const arr = Array.from(files);
      const valid = arr.filter((f) => f.size <= MAX_ATTACHMENT_SIZE);
      const newAttachments: InputAttachment[] = valid.map((f) => ({
        id: generateId(),
        type,
        name: f.name,
        size: f.size,
      }));
      updateAttachments([...attachments, ...newAttachments]);
    },
    [attachments, updateAttachments],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (e.target.files?.length) {
      addFiles(e.target.files, 'file');
      e.target.value = '';
    }
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (e.target.files?.length) {
      addFiles(e.target.files, 'image');
      e.target.value = '';
    }
  };

  // 任务11：Ctrl+V 粘贴图片
  const handlePaste = (e: React.ClipboardEvent): void => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      addFiles(imageFiles, 'image');
    }
  };

  const removeAttachment = (id: string): void => {
    updateAttachments(attachments.filter((a) => a.id !== id));
  };

  // 任务11：长按录音（模拟，实际录音需后端支持）
  const handleMicDown = (): void => {
    setIsRecording(true);
  };
  const handleMicUp = (): void => {
    if (isRecording) {
      setIsRecording(false);
      // 录音占位：在实际接入时替换为真实录音逻辑
      onInputChange(inputValue + (inputValue ? ' ' : '') + '[语音消息]');
    }
  };

  return (
    <div className="sprite-chat-input">
      {attachments.length > 0 && (
        <div className="sprite-attachments">
          {attachments.map((att) => (
            <div key={att.id} className="sprite-attachment" title={att.name}>
              {att.type === 'image' ? (
                <ImagePlus size={12} strokeWidth={1.75} />
              ) : (
                <Paperclip size={12} strokeWidth={1.75} />
              )}
              <span>{att.name}</span>
              <button
                type="button"
                className="sprite-attachment-remove"
                onClick={() => removeAttachment(att.id)}
                aria-label={`移除 ${att.name}`}
              >
                <X size={12} strokeWidth={2} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="sprite-chat-input-row">
        {/* 任务6：工具栏浮动无边框 */}
        <div className="sprite-input-toolbar">
          <button
            type="button"
            className={`sprite-toolbar-button ${isRecording ? 'is-active' : ''}`}
            onMouseDown={handleMicDown}
            onMouseUp={handleMicUp}
            onMouseLeave={handleMicUp}
            title="语音输入（长按）"
            aria-label="语音输入"
            disabled={isSending}
          >
            <Mic size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="sprite-toolbar-button"
            onClick={() => imageInputRef.current?.click()}
            title="上传图片"
            aria-label="上传图片"
            disabled={isSending}
          >
            <ImagePlus size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="sprite-toolbar-button"
            onClick={() => fileInputRef.current?.click()}
            title="上传文件"
            aria-label="上传文件"
            disabled={isSending}
          >
            <Paperclip size={16} strokeWidth={1.75} />
          </button>
          {onToggleMemoryPanel && (
            <button
              type="button"
              className={`sprite-toolbar-button ${isMemoryPanelOpen ? 'is-active' : ''}`}
              onClick={onToggleMemoryPanel}
              title="助手记忆"
              aria-label="查看助手记忆"
              disabled={isSending}
            >
              <Brain size={16} strokeWidth={1.75} />
            </button>
          )}
        </div>

        {/* 任务5：透明边框输入框 */}
        <input
          className="sprite-input-box"
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={handlePaste}
          placeholder="输入问题，我会帮你操作..."
          disabled={isSending}
          aria-label="输入消息"
        />

        {isBusy ? (
          <button
            type="button"
            className="sprite-send-btn sprite-send-btn-stop"
            onClick={onStop}
            title="停止生成"
            aria-label="停止生成"
          >
            <Square size={14} strokeWidth={2} fill="currentColor" />
          </button>
        ) : (
          <button
            type="button"
            className="sprite-send-btn"
            onClick={onSend}
            disabled={!inputValue.trim() || sendCooldown > 0}
            title={sendCooldown > 0 ? `请等待 ${sendCooldown}s` : '发送'}
            aria-label="发送消息"
          >
            {sendCooldown > 0 ? `${sendCooldown}s` : <Send size={14} strokeWidth={2} />}
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={handleFileChange}
        multiple
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleImageChange}
        multiple
      />
    </div>
  );
};

export default ChatInputBar;
