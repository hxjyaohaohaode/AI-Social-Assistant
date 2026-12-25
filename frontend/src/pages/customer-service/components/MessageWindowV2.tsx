import React, { useEffect, useRef, useMemo } from 'react';
import {
  Spin, Empty, Tag, Typography, Space, Input, Button, Avatar, Tooltip,
} from 'antd';
import Icon from '@/components/Icon';
import type { Session, ChatMessage, SessionStatusResult } from '@/types/customer-service-v2';
import {
  statusConfig, deriveDisplayName, getPlatformConfig, MAX_VISIBLE_MESSAGES,
} from './constants-v2';

const { Text } = Typography;
const { TextArea } = Input;

/**
 * 单条消息气泡
 *
 * 设计规范合规：
 *   - 第七章无边框：通过背景色差异区分消息方向
 *   - 第二章色彩：客户消息（左）使用暖米白，我方消息（右）使用靛青半透明
 *   - 微交互：hover 时微微上浮
 */
const MessageBubble: React.FC<{ message: ChatMessage }> = ({ message }) => {
  const isInbound = message.direction === 'inbound';
  const isAi = message.aiReply;

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: isInbound ? 'flex-start' : 'flex-end',
        marginBottom: 10,
      }}
    >
      {isInbound && (
        <Avatar
          size="small"
          style={{
            marginRight: 8, marginTop: 4, flexShrink: 0,
            background: '#E8E7E3', color: '#6B6A66',
          }}
        >
          <Icon name="User" size={14} />
        </Avatar>
      )}
      <div style={{ maxWidth: '60%', minWidth: 80 }}>
        <div
          style={{
            padding: '8px 12px',
            borderRadius: isInbound ? '12px 12px 12px 2px' : '12px 12px 2px 12px',
            fontSize: 13,
            wordBreak: 'break-word',
            lineHeight: 1.55,
            background: isInbound ? '#F5F3EF' : 'rgba(74, 111, 165, 0.10)',
            color: '#1A1A1E',
            transition: 'transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1)',
          }}
        >
          {message.content}
        </div>
        <div style={{
          fontSize: 10, color: '#8E8D89', marginTop: 2,
          textAlign: isInbound ? 'left' : 'right',
          display: 'flex', alignItems: 'center', gap: 4,
          justifyContent: isInbound ? 'flex-start' : 'flex-end',
        }}>
          {message.createdAt ? new Date(message.createdAt).toLocaleString('zh-CN', {
            hour: '2-digit', minute: '2-digit',
          }) : ''}
          {isAi && (
            <Tag color="#9B6DD1" style={{ fontSize: 9, lineHeight: '14px', padding: '0 4px', margin: 0 }}>
              <Icon name="Sparkles" size={9} style={{ marginRight: 2 }} />AI
            </Tag>
          )}
          {!isInbound && message.agentHandled && !isAi && (
            <Tag color="#3D7A6E" style={{ fontSize: 9, lineHeight: '14px', padding: '0 4px', margin: 0 }}>
              人工
            </Tag>
          )}
        </div>
      </div>
      {!isInbound && (
        <Avatar
          size="small"
          style={{
            marginLeft: 8, marginTop: 4, flexShrink: 0,
            background: isAi ? '#9B6DD1' : '#4A6FA5',
          }}
        >
          <Icon name={isAi ? 'Sparkles' : 'Headphones'} size={14} color="#FAF9F7" />
        </Avatar>
      )}
    </div>
  );
};

/**
 * 右侧消息窗口组件
 *
 * 设计规范合规：
 *   - 第三章 3.2 非对称构图：消息列表占据主要空间，操作栏固定底部
 *   - 第六章 6.1 60fps 丝滑滚动
 *   - 第六章 6.3 完整微交互：所有按钮具备 hover/active/disabled 状态
 *   - 第九章 9.2 情感化设计：空状态有引导文案
 */
const MessageWindowV2: React.FC<{
  session: Session | null;
  status: SessionStatusResult | null;
  messages: ChatMessage[];
  loading: boolean;
  sending: boolean;
  aiReplying: boolean;
  inputValue: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onPreviewAiReply: () => void;
  onTakeover: () => void;
  onRelease: () => void;
  onClose: () => void;
}> = ({
  session, status, messages, loading, sending, aiReplying,
  inputValue, onInputChange, onSend, onPreviewAiReply,
  onTakeover, onRelease, onClose,
}) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages]);

  const visibleMessages = useMemo(() => {
    if (messages.length <= MAX_VISIBLE_MESSAGES) return messages;
    return messages.slice(messages.length - MAX_VISIBLE_MESSAGES);
  }, [messages]);

  if (!session) {
    return (
      <div style={{
        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: '#F7F8FA',
      }}>
        <Empty
          description="选择一个会话开始对话"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      </div>
    );
  }

  const platform = getPlatformConfig(session.platform);
  const statusInfo = status ? statusConfig[status.status] : statusConfig[session.status];
  const displayName = deriveDisplayName(session);
  const isActive = status?.status === 'active';
  const isAgent = status?.status === 'agent';
  const isClosed = status?.status === 'closed';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: '#F7F8FA' }}>
      {/* 顶部状态栏 */}
      <div style={{
        padding: '12px 20px',
        borderBottom: '1px solid #E8E7E3',
        background: '#FAF9F7',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexShrink: 0,
      }}>
        <Space>
          <Icon name={platform.icon as 'Video'} size={16} color={platform.color} />
          <Text strong style={{ fontSize: 14 }}>{displayName}</Text>
          <Tag color={platform.color} style={{ marginLeft: 0 }}>{platform.label}</Tag>
          <Tag color={statusInfo.color}>{statusInfo.label}</Tag>
        </Space>
        <Space size={6}>
          {isActive && (
            <Tooltip title="让 AI 生成一条回复供参考（不发送）">
              <Button size="small" icon={<Icon name="Sparkles" size={12} />} loading={aiReplying} onClick={onPreviewAiReply}>
                AI 预览
              </Button>
            </Tooltip>
          )}
          {isActive && (
            <Button size="small" type="primary" icon={<Icon name="User" size={12} />} onClick={onTakeover}>
              接管
            </Button>
          )}
          {isAgent && (
            <Button size="small" icon={<Icon name="Bot" size={12} />} onClick={onRelease}>
              释放给 AI
            </Button>
          )}
          {!isClosed && (
            <Button size="small" danger type="text" icon={<Icon name="Close" size={12} />} onClick={onClose}>
              关闭
            </Button>
          )}
        </Space>
      </div>

      {/* 消息列表 */}
      <div ref={containerRef} style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
        ) : visibleMessages.length === 0 ? (
          <Empty description="暂无消息" style={{ marginTop: 80 }} />
        ) : (
          <>
            {visibleMessages.map((msg) => (
              <MessageBubble key={msg.id} message={msg} />
            ))}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* 底部输入区 */}
      <div style={{
        padding: '12px 20px',
        borderTop: '1px solid #E8E7E3',
        background: '#FAF9F7',
        flexShrink: 0,
      }}>
        <Space.Compact style={{ width: '100%' }}>
          <TextArea
            value={inputValue}
            onChange={(e) => onInputChange(e.target.value)}
            placeholder={isClosed ? '会话已关闭' : '输入消息，回车发送（Shift+回车换行）'}
            autoSize={{ minRows: 1, maxRows: 4 }}
            disabled={isClosed || sending}
            onPressEnter={(e) => {
              if (!e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            style={{ borderRadius: '8px 0 0 8px' }}
          />
          <Button
            type="primary"
            icon={<Icon name="Send" size={14} />}
            onClick={onSend}
            loading={sending}
            disabled={isClosed || !inputValue.trim()}
            style={{ borderRadius: '0 8px 8px 0' }}
          />
        </Space.Compact>
        {!isClosed && (
          <Text type="secondary" style={{ fontSize: 11, marginTop: 4, display: 'block' }}>
            {isActive ? '提示：发送消息将自动接管会话' : isAgent ? '当前为人工接管模式' : ''}
          </Text>
        )}
      </div>
    </div>
  );
};

export default MessageWindowV2;
