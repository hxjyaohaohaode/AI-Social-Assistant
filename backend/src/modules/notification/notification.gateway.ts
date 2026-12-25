import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

/**
 * JWT payload 结构 — P1-08: 与 auth.service.ts JwtPayload 保持一致(role_codes 而非 roles)
 */
interface JwtPayload {
  sub: string;
  email: string;
  role_codes: string[];
}

/**
 * P1-08: 从 WebSocket 握手请求的 cookie 中提取 access_token。
 *
 * 设计意图:
 *   - 前端 P1-08 起不再通过 auth.token 传递 access_token,改为依赖 httpOnly cookie
 *   - socket.io same-origin 握手会自动携带 cookie(跨域需 withCredentials: true)
 */
function extractAccessTokenFromCookie(handshake: { headers: { cookie?: string } }): string | null {
  const cookieHeader = handshake.headers.cookie;
  if (!cookieHeader) {
    return null;
  }
  const cookies = cookieHeader.split(';');
  for (const cookie of cookies) {
    const [name, value] = cookie.trim().split('=');
    if (name === 'access_token') {
      return decodeURIComponent(value);
    }
  }
  return null;
}

@WebSocketGateway({
  cors: {
    origin: '*',
    credentials: true,
  },
})
export class NotificationGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(NotificationGateway.name);
  private readonly userSockets: Map<string, Set<string>> = new Map();

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  handleConnection(client: Socket): void {
    try {
      // P1-08: 优先 auth.token(向后兼容),回退 query.token,再回退 cookie 中的 access_token
      const token =
        (client.handshake.auth?.token as string | undefined) ||
        (client.handshake.query?.token as string | undefined) ||
        extractAccessTokenFromCookie(client.handshake);
      if (!token) {
        this.logger.warn(`WebSocket连接缺少Token: ${client.id}`);
        client.disconnect();
        return;
      }

      const payload = this.jwtService.verify<JwtPayload>(token, {
        secret: this.configService.get<string>('JWT_SECRET', ''),
      });

      const userId = payload.sub;
      if (!this.userSockets.has(userId)) {
        this.userSockets.set(userId, new Set());
      }
      this.userSockets.get(userId)!.add(client.id);
      client.data.userId = userId;
      this.logger.log(`用户 ${userId} 连接 WebSocket: ${client.id}`);
    } catch (error) {
      this.logger.warn(`WebSocket认证失败: ${client.id}, ${(error as Error).message}`);
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket): void {
    const userId = client.data?.userId as string | undefined;
    if (userId && this.userSockets.has(userId)) {
      this.userSockets.get(userId)!.delete(client.id);
      if (this.userSockets.get(userId)!.size === 0) {
        this.userSockets.delete(userId);
      }
    }
  }

  sendToUser(userId: string, event: string, data: unknown): void {
    const sockets = this.userSockets.get(userId);
    if (sockets) {
      for (const socketId of sockets) {
        this.server.to(socketId).emit(event, data);
      }
    }
  }

  /** 广播事件给所有在线用户 */
  broadcast(event: string, data: unknown): void {
    this.server.emit(event, data);
  }
}
