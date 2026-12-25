import { create } from 'zustand';
import type { ReviewReport } from '@/components/SpriteAssistant/types';

/**
 * 消息元数据：承载附件类卡片（任务26 审片报告）
 * 设计意图：避免侵入 content 字段，让卡片由结构化数据驱动渲染
 */
export interface ChatMessageMetadata {
  /** Task 26：审片报告（presence triggers AutoReviewCard rendering） */
  reviewReport?: ReviewReport;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** Task 26：可选元数据，承载审片报告等结构化卡片 */
  metadata?: ChatMessageMetadata;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

interface SpriteStoreState {
  messages: ChatMessage[];
  conversations: Conversation[];
  activeConversationId: string;
  addMessage: (message: ChatMessage) => void;
  updateLastAssistantMessage: (content: string) => void;
  updateConversationTitle: (title: string) => void;
  clearMessages: () => void;
  removeLastAssistantMessage: () => void;
  createConversation: () => void;
  switchConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
}

const CONVERSATIONS_KEY = 'sprite-conversations';
const ACTIVE_KEY = 'sprite-active-id';
const MAX_CONVERSATIONS = 20;
const MAX_MESSAGES = 42;

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function loadConversations(): Conversation[] {
  try {
    const stored = localStorage.getItem(CONVERSATIONS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        return parsed.sort((a, b) => b.updatedAt - a.updatedAt);
      }
    }
  } catch {
    // ignore
  }
  const defaultConv: Conversation = {
    id: generateId(),
    title: '新对话',
    messages: [
      {
        role: 'assistant',
        content:
          '你好！我是顺势而为AI矩阵的全能助手——小势。\n\n我现在能看到你所在的页面，知道系统里有哪些数据，了解你的API Key配了哪些、少了哪些，还能帮你优化提示词和排查问题。\n\n我可以帮你：\n① 精准导航：告诉你去哪个页面、点哪个按钮\n② 诊断纠错：定位问题根因，指出配置缺失\n③ 优化提示词：图片/视频/文案提示词优化\n④ 数据解读：分析你的运营数据，给出建议\n⑤ 操作加速：从绑定账号到发布内容的全流程指导\n⑥ API密钥：在 /settings/api-keys 配置AI密钥（各AI页面顶部有引导提示）\n⑦ 平台集成：在 /settings/platform 配置抖音OAuth凭证（新功能！）\n\n你在哪个页面？有什么需要我帮忙的？',
      },
    ],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  saveConversations([defaultConv]);
  localStorage.setItem(ACTIVE_KEY, defaultConv.id);
  return [defaultConv];
}

function saveConversations(conversations: Conversation[]): void {
  try {
    const trimmed = conversations.slice(0, MAX_CONVERSATIONS);
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

function loadActiveId(conversations: Conversation[]): string {
  try {
    const stored = localStorage.getItem(ACTIVE_KEY);
    if (stored && conversations.some((c) => c.id === stored)) return stored;
  } catch {
    // ignore
  }
  return conversations[0]?.id || generateId();
}

const initialConversations = loadConversations();
const initialActiveId = loadActiveId(initialConversations);
const initialMessages =
  initialConversations.find((c) => c.id === initialActiveId)?.messages || initialConversations[0]?.messages || [];

export const useSpriteStore = create<SpriteStoreState>((set) => ({
  messages: initialMessages,
  conversations: initialConversations,
  activeConversationId: initialActiveId,

  addMessage: (message) =>
    set((state) => {
      const newMessages = [...state.messages, message];
      let conversations = state.conversations.map((c) =>
        c.id === state.activeConversationId
          ? {
            ...c,
            messages: newMessages.length > MAX_MESSAGES ? [newMessages[0], ...newMessages.slice(-(MAX_MESSAGES - 1))] : newMessages,
            updatedAt: Date.now(),
            title: c.messages.length <= 1 && message.role === 'user' ? message.content.slice(0, 30) : c.title,
          }
          : c,
      );
      conversations = conversations.sort((a, b) => b.updatedAt - a.updatedAt);
      saveConversations(conversations);
      return { messages: newMessages, conversations };
    }),

  updateLastAssistantMessage: (content) =>
    set((state) => {
      const messages = [...state.messages];
      const lastIdx = messages.length - 1;
      if (lastIdx >= 0 && messages[lastIdx].role === 'assistant') {
        messages[lastIdx] = { ...messages[lastIdx], content };
      }
      let conversations = state.conversations.map((c) =>
        c.id === state.activeConversationId ? { ...c, messages, updatedAt: Date.now() } : c,
      );
      conversations = conversations.sort((a, b) => b.updatedAt - a.updatedAt);
      saveConversations(conversations);
      return { messages, conversations };
    }),

  updateConversationTitle: (title) =>
    set((state) => {
      let conversations = state.conversations.map((c) =>
        c.id === state.activeConversationId ? { ...c, title, updatedAt: Date.now() } : c,
      );
      conversations = conversations.sort((a, b) => b.updatedAt - a.updatedAt);
      saveConversations(conversations);
      return { conversations };
    }),

  clearMessages: () => {
    const initial = [{ role: 'assistant' as const, content: '对话已清除，有什么新问题吗？' }];
    set((state) => {
      const conversations = state.conversations.map((c) =>
        c.id === state.activeConversationId ? { ...c, messages: initial, updatedAt: Date.now() } : c,
      );
      saveConversations(conversations);
      return { messages: initial, conversations };
    });
  },

  // 移除当前会话最后一条 assistant 消息（用于失败重试前清理错误气泡）
  removeLastAssistantMessage: () => {
    set((state) => {
      const messages = [...state.messages];
      const lastIdx = messages.length - 1;
      if (lastIdx >= 0 && messages[lastIdx].role === 'assistant') {
        messages.pop();
      }
      let conversations = state.conversations.map((c) =>
        c.id === state.activeConversationId ? { ...c, messages, updatedAt: Date.now() } : c,
      );
      conversations = conversations.sort((a, b) => b.updatedAt - a.updatedAt);
      saveConversations(conversations);
      return { messages, conversations };
    });
  },

  createConversation: () => {
    const id = generateId();
    const newConv: Conversation = {
      id,
      title: '新对话',
      messages: [
        {
          role: 'assistant',
          content:
            '你好！我是顺势而为AI矩阵的智能助手，你可以叫我小势。\n\n我可以帮你：\n①了解系统各功能模块的使用方法\n②指导你完成具体操作步骤\n③解答系统相关问题\n④分析数据和优化建议\n⑤配置AI密钥（/settings/api-keys）和平台OAuth（/settings/platform）\n\n请问有什么可以帮你的？',
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    set((state) => {
      const conversations = [newConv, ...state.conversations].slice(0, MAX_CONVERSATIONS);
      saveConversations(conversations);
      localStorage.setItem(ACTIVE_KEY, id);
      return { conversations, activeConversationId: id, messages: newConv.messages };
    });
  },

  switchConversation: (id) => {
    set((state) => {
      const conv = state.conversations.find((c) => c.id === id);
      if (!conv) return state;
      localStorage.setItem(ACTIVE_KEY, id);
      return { activeConversationId: id, messages: conv.messages };
    });
  },

  deleteConversation: (id) => {
    set((state) => {
      const conversations = state.conversations.filter((c) => c.id !== id);
      if (conversations.length === 0) {
        const newConv: Conversation = {
          id: generateId(),
          title: '新对话',
          messages: [
            {
              role: 'assistant',
              content:
                '你好！我是顺势而为AI矩阵的智能助手，你可以叫我小势。\n\n我可以帮你：\n①了解系统各功能模块的使用方法\n②指导你完成具体操作步骤\n③解答系统相关问题\n④分析数据和优化建议\n⑤配置AI密钥（/settings/api-keys）和平台OAuth（/settings/platform）\n\n请问有什么可以帮你的？',
            },
          ],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        saveConversations([newConv]);
        localStorage.setItem(ACTIVE_KEY, newConv.id);
        return { conversations: [newConv], activeConversationId: newConv.id, messages: newConv.messages };
      }
      saveConversations(conversations);
      if (id === state.activeConversationId) {
        const newActive = conversations[0];
        localStorage.setItem(ACTIVE_KEY, newActive.id);
        return { conversations, activeConversationId: newActive.id, messages: newActive.messages };
      }
      return { conversations };
    });
  },
}));
