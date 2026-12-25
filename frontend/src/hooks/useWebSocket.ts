import { useEffect, useRef, useCallback } from 'react';
import { useWebSocketStore } from '@/store/useWebSocketStore';

interface UseWebSocketOptions {
  onMessage?: (event: string, data: unknown) => void;
  autoConnect?: boolean;
}

/**
 * WebSocket 订阅 Hook（组件级）
 *
 * P0-3 修复：本 hook 仅负责触发 connect 与订阅事件，cleanup 不再调用 disconnect()。
 * 连接生命周期由应用级组件（BasicLayout）统一管理，避免多组件卸载时误杀全局连接。
 *
 * 2026-08-22 契约对齐：
 * - AI 进度事件改为 snake_case 'ai_generation_progress'（旧 'ai:progress' 由 store 双注册过渡）
 * - 移除死监听器 'notification'（后端通知网关从不发送该事件名），系统级消息走 'system_alert'
 * - 后端还会广播 'analytics_realtime'（实时统计），前端暂无消费者属正常现象，
 *   故此处不加监听；后续如需实时图表可直接订阅该事件名
 */
export function useWebSocket(options: UseWebSocketOptions = {}) {
  const { onMessage, autoConnect = true } = options;
  const socket = useWebSocketStore((s) => s.socket);
  const isConnected = useWebSocketStore((s) => s.isConnected);
  const connect = useWebSocketStore((s) => s.connect);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  // 仅触发 connect，cleanup 不调用 disconnect（由 BasicLayout 统一管理）
  useEffect(() => {
    if (autoConnect && !isConnected) {
      connect();
    }
  }, [autoConnect, isConnected, connect]);

  // 订阅事件，cleanup 仅取消订阅
  useEffect(() => {
    if (!socket) return;

    const handlers: Array<[string, (...args: unknown[]) => void]> = [
      // 2026-08-22：'notification' 为死事件名已移除；系统级通知统一走 'system_alert'
      ['system_alert', (data: unknown) => onMessageRef.current?.('system_alert', data)],
      ['ai_generation_progress', (data: unknown) => onMessageRef.current?.('ai_generation_progress', data)],
      ['publish:result', (data: unknown) => onMessageRef.current?.('publish:result', data)],
      // 修复5：订阅账号健康检查实时更新事件，监控页据此刷新
      ['account:health-update', (data: unknown) => onMessageRef.current?.('account:health-update', data)],
    ];

    handlers.forEach(([event, handler]) => {
      socket.on(event, handler);
    });

    return () => {
      handlers.forEach(([event, handler]) => {
        socket.off(event, handler);
      });
    };
  }, [socket]);

  const emit = useCallback(
    (event: string, data: unknown) => {
      if (socket?.connected) {
        socket.emit(event, data);
      }
    },
    [socket],
  );

  return { isConnected, emit, reconnect: connect };
}