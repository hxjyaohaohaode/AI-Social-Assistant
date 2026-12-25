import { create } from 'zustand';
import { io, Socket } from 'socket.io-client';
import { useAuthStore } from './useAuthStore';

interface PublishResult {
  type: 'publish_result';
  recordId: string;
  status: string;
  contentTitle?: string;
  platform?: string;
  accountName?: string;
  errorMessage?: string;
}

type PublishResultListener = (data: PublishResult) => void;

/** 2026-08-23 实时联动接线：通用服务端事件处理器（载荷不定型，由消费方自行收窄） */
type ServerEventHandler = (payload: unknown) => void;

interface WebSocketState {
  socket: Socket | null;
  isConnected: boolean;
  notifications: Array<{
    id: string;
    type: string;
    title: string;
    content: string;
    createdAt: string;
  }>;
  connect: () => void;
  disconnect: () => void;
  addNotification: (notification: { id: string; type: string; title: string; content: string; createdAt: string }) => void;
  clearNotifications: () => void;
  subscribePublishResult: (listener: PublishResultListener) => () => void;
  /** 2026-08-23 实时联动接线：通用事件订阅，返回退订函数；socket 未建时也可注册，connect 后统一绑定 */
  onServerEvent: (event: string, cb: ServerEventHandler) => () => void;
}

export const useWebSocketStore = create<WebSocketState>((set, get) => {
  const publishResultListeners = new Set<PublishResultListener>();
  // 2026-08-23 实时联动接线：通用订阅注册表——socket 未建时也允许先注册，
  // connect 建立后对注册表中每个事件统一绑定一次分发器（每事件仅一个 socket.on）
  const serverEventRegistry = new Map<string, Set<ServerEventHandler>>();
  // 当前 socket 上已绑定过分发器的事件名（防重复绑定；socket 释放时清空以便重建）
  const boundServerEvents = new Set<string>();

  const dispatchServerEvent = (event: string, payload: unknown) => {
    serverEventRegistry.get(event)?.forEach((handler) => {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[WebSocket] ${event} listener error:`, err);
      }
    });
  };

  const ensureServerEventBound = (socket: Socket, event: string) => {
    if (boundServerEvents.has(event)) return;
    boundServerEvents.add(event);
    socket.on(event, (payload: unknown) => dispatchServerEvent(event, payload));
  };

  return {
    socket: null,
    isConnected: false,
    notifications: [],

    connect: () => {
      // P1-08: 认证态判断基于 useAuthStore.user(不再读取 localStorage token)
      // 未登录用户不发起 WebSocket 连接,避免无谓的连接-拒绝-重连循环
      const { user } = useAuthStore.getState();
      if (!user) return;

      // P0-2 修复：只要 socket 引用存在就不再创建，避免"连接中"状态下重复 io() 导致旧 socket 泄露
      const existingSocket = get().socket;
      if (existingSocket) return;

      // 2026-08-22 契约对齐：后端 Socket.IO 网关命名空间为 '/realtime'（path 保持默认 /socket.io）
      const socket = io('/realtime', {
        transports: ['websocket'],
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 3000,
        // P1-08: 通过 httpOnly cookie 鉴权(socket.io same-origin 自动携带 cookie)
        // 跨域时 withCredentials: true 确保发送 cookie
        withCredentials: true,
      });

      socket.on('connect', () => set({ isConnected: true }));
      socket.on('disconnect', () => set({ isConnected: false }));

      // P1-1 修复：处理连接错误与重连失败，避免用户面对"假死"状态
      // 注：移除 import.meta.env.DEV 检查（UmiJS v4 基于 webpack，不支持 Vite 特有 API）
      // WebSocket 连接错误在生产环境也有诊断价值，直接输出 console.warn
      socket.on('connect_error', (err: Error) => {
        set({ isConnected: false });
        console.warn('[WebSocket] connect_error:', err.message);
      });
      socket.io.on('reconnect_failed', () => {
        set({ isConnected: false });
        // 2026-08-22 修复：重连耗尽后释放 socket 引用并断开管理器，
        // 否则 connect() 因 existingSocket 存在而提前返回，连接永远无法重建
        console.warn('[WebSocket] reconnect_failed: 已达到最大重连次数，释放 socket 引用以便下次重建');
        try {
          socket.removeAllListeners();
          socket.disconnect();
        } catch (err) {
          console.warn('[WebSocket] 释放 socket 失败:', err);
        }
        // 2026-08-23 实时联动接线：socket 释放后清空绑定标记，下次 connect 对注册表重新绑定
        boundServerEvents.clear();
        set({ socket: null });
      });

      // 2026-08-22 过渡：后端通知网关真实事件为 system_alert（publish:result / system_alert /
      // account:health-update / analytics_realtime）。旧事件名 'notification' 后端从不发送，
      // 属死监听器，已移除；system_alert 监听见下方。

      socket.on('publish:result', (data: PublishResult) => {
        publishResultListeners.forEach((listener) => {
          try {
            listener(data);
          } catch (err) {
            console.error('[WebSocket] publishResult listener error:', err);
          }
        });
        if (data.status === 'published' || data.status === 'failed') {
          get().addNotification({
            id: `publish-${data.recordId}-${Date.now()}`,
            type: 'publish',
            title: data.status === 'published' ? '发布成功' : '发布失败',
            content: data.status === 'published'
              ? `「${data.contentTitle || ''}」已成功发布至${data.platform || ''}(${data.accountName || ''})`
              : `「${data.contentTitle || ''}」发布至${data.platform || ''}失败: ${data.errorMessage || '未知错误'}`,
            createdAt: new Date().toISOString(),
          });
        }
      });

      // 2026-08-22 契约对齐：AI 进度事件改为 snake_case（ai_generation_progress）。
      // 同一 handler 双注册新旧事件名，保留 'ai:progress' 一版过渡（旧后端灰度兼容），
      // 过渡期结束后移除旧事件名监听。
      const handleAiProgress = (data: { taskId: string; progress: number; step?: string }) => {
        get().addNotification({
          id: `ai-progress-${data.taskId}-${Date.now()}`,
          type: 'ai_progress',
          title: 'AI 任务进度',
          content: data.step ? `任务 ${data.taskId}：${data.step} (${data.progress}%)` : `任务 ${data.taskId}：${data.progress}%`,
          createdAt: new Date().toISOString(),
        });
      };
      socket.on('ai_generation_progress', handleAiProgress);
      // 2026-08-22 过渡：旧事件名监听，仅作向后兼容
      socket.on('ai:progress', handleAiProgress);

      // 2026-08-22 新增：AI 生成完成/失败事件（后端 ai-generation.processor.ts，
      // 事件名 ai_generation_complete / ai_generation_failed）
      socket.on('ai_generation_complete', (data: { taskId: string; resultType?: string }) => {
        get().addNotification({
          id: `ai-complete-${data.taskId}-${Date.now()}`,
          type: 'ai_progress',
          title: 'AI 任务完成',
          content: `任务 ${data.taskId} 已生成完成`,
          createdAt: new Date().toISOString(),
        });
      });
      socket.on('ai_generation_failed', (data: { taskId: string; error?: string }) => {
        get().addNotification({
          id: `ai-failed-${data.taskId}-${Date.now()}`,
          type: 'ai_progress',
          title: 'AI 任务失败',
          content: `任务 ${data.taskId} 生成失败${data.error ? `：${data.error}` : ''}`,
          createdAt: new Date().toISOString(),
        });
      });

      // 订阅后端 notification.service.ts 广播的 'system_alert' 事件
      socket.on('system_alert', (data: { title: string; body: string; timestamp: string }) => {
        get().addNotification({
          id: `system-alert-${Date.now()}`,
          type: 'system_alert',
          title: data.title || '系统通知',
          content: data.body || '',
          createdAt: data.timestamp || new Date().toISOString(),
        });
      });

      // 2026-08-23 实时联动接线：连接建立后为注册表中所有事件统一绑定分发器
      //（覆盖连接前已注册的事件；连接后新注册的在 onServerEvent 内即时补绑）
      serverEventRegistry.forEach((_handlers, event) => ensureServerEventBound(socket, event));

      set({ socket });
    },

    disconnect: () => {
      const { socket, isConnected } = get();
      // 2026-08-22 幂等化：无 socket 且已处于断开态时重复调用为无害 no-op
      if (!socket) {
        if (!isConnected) return;
        set({ isConnected: false });
        return;
      }
      // P1-2 修复：清理所有监听器与 listener Set，避免引用泄露
      socket.removeAllListeners();
      socket.disconnect();
      publishResultListeners.clear();
      // 2026-08-23 实时联动接线：socket 释放后清空绑定标记（注册表保留，组件退订自行管理）
      boundServerEvents.clear();
      set({ socket: null, isConnected: false });
    },

    addNotification: (notification) =>
      set((state) => ({
        notifications: [notification, ...state.notifications].slice(0, 50),
      })),

    clearNotifications: () => set({ notifications: [] }),

    subscribePublishResult: (listener: PublishResultListener) => {
      publishResultListeners.add(listener);
      return () => {
        publishResultListeners.delete(listener);
      };
    },

    // 2026-08-23 实时联动接线：通用订阅入口——socket 未建时仅入注册表，
    // connect 时统一绑定；socket 已建时立即补绑该事件（每事件仅绑定一次分发器）
    onServerEvent: (event, cb) => {
      let handlers = serverEventRegistry.get(event);
      if (!handlers) {
        handlers = new Set();
        serverEventRegistry.set(event, handlers);
      }
      handlers.add(cb);
      const currentSocket = get().socket;
      if (currentSocket) ensureServerEventBound(currentSocket, event);
      return () => {
        const registered = serverEventRegistry.get(event);
        if (!registered) return;
        registered.delete(cb);
        if (registered.size === 0) serverEventRegistry.delete(event);
      };
    },
  };
});