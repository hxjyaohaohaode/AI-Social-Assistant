import React, { useState, useEffect, useCallback } from 'react';
import { App, Typography, Space, Button, Card } from 'antd';
import Icon from '@/components/Icon';
import SessionListPanelV2 from './components/SessionListPanelV2';
import MessageWindowV2 from './components/MessageWindowV2';
import {
  getSessions, getSessionMessages, sendMessage as sendMessageApi,
  markSessionAsRead, previewAiReply, takeoverSession, releaseSessionToAi,
  closeSession, getSessionStatus,
} from '@/services/customer-service-v2';
import type {
  Session, ChatMessage, SessionStatusResult,
} from '@/types/customer-service-v2';
import { SESSION_PAGE_SIZE, MESSAGE_PAGE_SIZE } from './components/constants-v2';

const { Title, Text } = Typography;

/**
 * 智能客服主页面（V2 版本）
 *
 * 架构说明：
 * - 主文件聚焦状态管理与编排逻辑
 * - 左栏（会话列表）拆分到 SessionListPanelV2 子组件
 * - 右栏（消息窗口 + 操作栏）拆分到 MessageWindowV2 子组件
 * - 常量与工具函数提取到 components/constants-v2.ts
 *
 * 设计规范合规：
 *   - 第三章 3.1 反模板化：采用"会话列表 + 消息窗口"模式，非传统侧边栏布局
 *   - 第三章 3.2 非对称构图：左侧固定 320px，右侧 flex:1
 *   - 第二章 色彩：浅色基调，无纯白纯黑
 *   - 第六章 6.2 Spring 动画：通过 cubic-bezier 模拟
 *
 * 后端接口来源：backend/src/modules/customer-service/customer-service.controller.ts
 * 信息时效：截至 2026-07-15
 */
const CustomerServiceV2Page: React.FC = () => {
  const { message, modal } = App.useApp();

  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [status, setStatus] = useState<SessionStatusResult | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);
  const [aiReplying, setAiReplying] = useState(false);

  const selectedSession = sessions.find((s) => s.id === selectedId) ?? null;

  /** 加载会话列表 */
  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const result = await getSessions({ page: 1, pageSize: SESSION_PAGE_SIZE });
      setSessions(result.data?.items ?? []);
    } catch {
      message.error('获取会话列表失败');
    } finally {
      setSessionsLoading(false);
    }
  }, [message]);

  /** 加载指定会话的消息 + 状态，并标记已读 */
  const loadSessionDetail = useCallback(async (sessionId: string) => {
    setMessagesLoading(true);
    try {
      const [msgResult, statusResult] = await Promise.all([
        getSessionMessages(sessionId, 1, MESSAGE_PAGE_SIZE),
        getSessionStatus(sessionId).catch(() => null),
      ]);
      setMessages(msgResult.data?.items ?? []);
      setStatus(statusResult?.data ?? null);
      // 标记已读（失败不阻塞主流程）
      markSessionAsRead(sessionId).catch(() => undefined);
      // 同步本地未读计数
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, unreadCount: 0 } : s)),
      );
    } catch {
      message.error('加载会话消息失败');
    } finally {
      setMessagesLoading(false);
    }
  }, [message]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  /** 选择会话 */
  const handleSelectSession = useCallback((session: Session) => {
    setSelectedId(session.id);
    setInputValue('');
    loadSessionDetail(session.id);
  }, [loadSessionDetail]);

  /** 发送消息（后端在 active 状态下会自动接管） */
  const handleSend = useCallback(async () => {
    if (!selectedId || !inputValue.trim()) return;
    const content = inputValue.trim();
    setInputValue('');
    setSending(true);
    try {
      const result = await sendMessageApi({ sessionId: selectedId, content });
      if (result.data) {
        setMessages((prev) => [...prev, result.data as ChatMessage]);
      }
      // 重新拉取状态（可能从 active 变为 agent）
      const statusResult = await getSessionStatus(selectedId);
      if (statusResult.data) {
        setStatus(statusResult.data);
      }
    } catch {
      message.error('发送失败');
      setInputValue(content);
    } finally {
      setSending(false);
    }
  }, [selectedId, inputValue, message]);

  /** 预览 AI 回复（不发送，仅填入输入框） */
  const handlePreviewAiReply = useCallback(async () => {
    if (!selectedId) return;
    setAiReplying(true);
    try {
      const result = await previewAiReply(selectedId);
      const reply = result.data?.reply;
      if (reply) {
        setInputValue(reply);
        message.success('AI 回复已生成，可编辑后发送');
      }
    } catch {
      message.error('AI 回复生成失败');
    } finally {
      setAiReplying(false);
    }
  }, [selectedId, message]);

  /** 接管会话 */
  const handleTakeover = useCallback(async () => {
    if (!selectedId) return;
    try {
      await takeoverSession(selectedId);
      message.success('已接管会话');
      const statusResult = await getSessionStatus(selectedId);
      if (statusResult.data) {
        setStatus(statusResult.data);
      }
      setSessions((prev) =>
        prev.map((s) => (s.id === selectedId ? { ...s, status: 'agent' } : s)),
      );
    } catch {
      message.error('接管失败');
    }
  }, [selectedId, message]);

  /** 释放回 AI */
  const handleRelease = useCallback(async () => {
    if (!selectedId) return;
    try {
      await releaseSessionToAi(selectedId);
      message.success('已释放给 AI');
      const statusResult = await getSessionStatus(selectedId);
      if (statusResult.data) {
        setStatus(statusResult.data);
      }
      setSessions((prev) =>
        prev.map((s) => (s.id === selectedId ? { ...s, status: 'active' } : s)),
      );
    } catch {
      message.error('释放失败');
    }
  }, [selectedId, message]);

  /** 关闭会话 */
  const handleClose = useCallback(async () => {
    if (!selectedId) return;
    modal.confirm({
      title: '关闭会话',
      content: '关闭后将不再接收新消息，确定关闭？',
      okText: '确认关闭',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await closeSession(selectedId);
          message.success('会话已关闭');
          const statusResult = await getSessionStatus(selectedId);
          if (statusResult.data) {
            setStatus(statusResult.data);
          }
          setSessions((prev) =>
            prev.map((s) => (s.id === selectedId ? { ...s, status: 'closed' } : s)),
          );
        } catch {
          message.error('关闭失败');
        }
      },
    });
  }, [selectedId, message, modal]);

  return (
    <div style={{ padding: 16, background: '#F7F8FA', minHeight: 'calc(100vh - 64px)' }}>
      {/* 顶部标题栏 */}
      <div style={{
        marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      }}>
        <div>
          <Title level={4} style={{ margin: 0, display: 'flex', alignItems: 'center' }}>
            <Icon name="MessageSquare" size={20} color="#4A6FA5" style={{ marginRight: 8 }} />
            智能客服工作台
          </Title>
          <Text type="secondary" style={{ fontSize: 12 }}>
            多平台消息聚合 · AI 自动回复 · 人工接管切换
          </Text>
        </div>
        <Space>
          <Button
            icon={<Icon name="Refresh" size={14} />}
            onClick={loadSessions}
            loading={sessionsLoading}
          >
            刷新
          </Button>
        </Space>
      </div>

      {/* 主体容器：左侧会话列表 + 右侧消息窗口 */}
      <Card
        styles={{ body: { padding: 0, height: 'calc(100vh - 200px)', overflow: 'hidden' } }}
        style={{
          height: 'calc(100vh - 200px)',
          borderRadius: 12,
          border: 'none',
          boxShadow: '0 2px 12px rgba(26,26,30,0.06)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', height: '100%' }}>
          <SessionListPanelV2
            sessions={sessions}
            loading={sessionsLoading}
            selectedId={selectedId}
            onSelect={handleSelectSession}
          />
          <MessageWindowV2
            session={selectedSession}
            status={status}
            messages={messages}
            loading={messagesLoading}
            sending={sending}
            aiReplying={aiReplying}
            inputValue={inputValue}
            onInputChange={setInputValue}
            onSend={handleSend}
            onPreviewAiReply={handlePreviewAiReply}
            onTakeover={handleTakeover}
            onRelease={handleRelease}
            onClose={handleClose}
          />
        </div>
      </Card>
    </div>
  );
};

export default CustomerServiceV2Page;
