/**
 * 实时推送服务 — 对外统一的实时事件推送入口
 *
 * 设计意图：
 *   1. 封装 RealtimeGateway 的底层推送逻辑，对外提供语义化 API
 *   2. 所有推送方法均带 try-catch，避免推送失败阻塞业务流程
 *   3. pushToRole 基于 Socket.IO 房间机制（连接时按 JWT.roles 自动加入）
 *   4. 结构化日志：推送失败时记录事件名/目标/错误，便于排障
 *
 * 使用方式：
 *   constructor(private readonly realtime: RealtimeService) {}
 *   this.realtime.pushToUser(userId, 'ai_generation_progress', { progress: 50 });
 *
 * 信息时效：截至 2026-07-19
 */
import { Injectable, Logger } from '@nestjs/common';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeEvent } from './realtime.events';

/** 用户房间名前缀（与 gateway 保持一致） */
const USER_ROOM_PREFIX = 'user:';
/** 角色房间名前缀（与 gateway 保持一致） */
const ROLE_ROOM_PREFIX = 'role:';

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);

  constructor(private readonly gateway: RealtimeGateway) {}

  /**
   * 推送事件给指定用户
   * @param userId 目标用户 ID
   * @param event 事件名（建议使用 RealtimeEvent 常量枚举）
   * @param data 事件载荷
   */
  pushToUser(userId: string, event: RealtimeEvent, data: unknown): void {
    try {
      const room = `${USER_ROOM_PREFIX}${userId}`;
      this.gateway.server.to(room).emit(event, data);
    } catch (error) {
      this.logger.warn(
        `推送事件失败 [user=${userId} event=${event}]: ${(error as Error).message}`,
      );
    }
  }

  /**
   * 广播事件给所有连接的客户端（慎用，仅用于全局通知）
   * @param event 事件名
   * @param data 事件载荷
   */
  pushToAll(event: RealtimeEvent, data: unknown): void {
    try {
      this.gateway.server.emit(event, data);
    } catch (error) {
      this.logger.warn(
        `广播事件失败 [event=${event}]: ${(error as Error).message}`,
      );
    }
  }

  /**
   * 推送事件给指定角色的所有用户
   * @param roleCode 角色名称（与 JWT payload.roles 字段一致，如 'super_admin'）
   * @param event 事件名
   * @param data 事件载荷
   */
  pushToRole(roleCode: string, event: RealtimeEvent, data: unknown): void {
    try {
      const room = `${ROLE_ROOM_PREFIX}${roleCode}`;
      this.gateway.server.to(room).emit(event, data);
    } catch (error) {
      this.logger.warn(
        `推送角色事件失败 [role=${roleCode} event=${event}]: ${(error as Error).message}`,
      );
    }
  }
}
