/**
 * 实时推送 WebSocket 网关
 *
 * 设计意图：
 *   1. 与 NotificationGateway 解耦：NotificationGateway 负责通知/发布结果广播，
 *      RealtimeGateway 负责业务级实时事件（AI 进度、任务状态变更等）按用户/角色精准推送
 *   2. 连接握手时通过 JWT 验证身份，并将 client 加入 `user:<id>` 与 `role:<code>` 房间
 *   3. RealtimeService 通过 `server.to(room).emit(event, data)` 实现定向推送
 *   4. namespace 设为 '/realtime' 与文档约定一致；与 NotificationGateway 默认命名空间互不冲突
 *
 * 安全要点：
 *   - 缺少 token 或 token 验证失败：立即断开连接，防止未授权推送
 *   - token 过期：client 需重新建链，由前端 reconnect 逻辑触发
 *   - 不信任 client.data：每次 emit 前都以服务端记录的 userId 为准
 *
 * 信息时效：截至 2026-07-19，基于 Socket.IO 4.x + NestJS 11 官方文档
 */
import {
    WebSocketGateway,
    WebSocketServer,
    OnGatewayConnection,
    OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';

/** JWT payload 结构 — P1-08: 与 auth.service.ts JwtPayload 保持一致(role_codes 而非 roles) */
interface JwtPayload {
    sub: string;
    email: string;
    role_codes: string[];
}

/** 用户房间名前缀（与 RealtimeService 保持一致） */
const USER_ROOM_PREFIX = 'user:';
/** 角色房间名前缀（与 RealtimeService 保持一致） */
const ROLE_ROOM_PREFIX = 'role:';

/**
 * P1-08: 从 WebSocket 握手请求的 cookie 中提取 access_token。
 *
 * 设计意图:
 *   - 前端 P1-08 起不再通过 auth.token 传递 access_token,改为依赖 httpOnly cookie
 *   - socket.io same-origin 握手会自动携带 cookie(跨域需 withCredentials: true)
 *   - 此函数手动解析 cookie 头(兼容未使用 cookie-parser 的场景)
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
    namespace: '/realtime',
    cors: {
        origin: true,
        credentials: true,
    },
})
export class RealtimeGateway
    implements OnGatewayConnection, OnGatewayDisconnect {
    @WebSocketServer()
    server!: Server;

    private readonly logger = new Logger(RealtimeGateway.name);

    constructor(
        private readonly jwtService: JwtService,
        private readonly configService: ConfigService,
    ) { }

    handleConnection(client: Socket): void {
        try {
            // P1-08: 优先 auth.token(向后兼容),回退 query.token,再回退 cookie 中的 access_token
            const rawToken =
                (client.handshake.auth?.token as string | undefined) ||
                (client.handshake.query?.token as string | undefined) ||
                extractAccessTokenFromCookie(client.handshake);
            if (!rawToken) {
                this.logger.warn(`连接拒绝：缺少 token, client=${client.id}`);
                client.disconnect();
                return;
            }

            const payload = this.jwtService.verify<JwtPayload>(rawToken, {
                secret: this.configService.get<string>('JWT_SECRET', ''),
            });

            const userId = payload.sub;
            if (!userId) {
                this.logger.warn(`连接拒绝：token 缺少 sub, client=${client.id}`);
                client.disconnect();
                return;
            }

            // 加入用户房间，供 pushToUser 定向推送
            client.join(`${USER_ROOM_PREFIX}${userId}`);

            // P1-08: 加入所有角色房间,供 pushToRole 群推(基于 role_codes,与 JWT payload 一致)
            const roleCodes = Array.isArray(payload.role_codes) ? payload.role_codes : [];
            for (const roleCode of roleCodes) {
                if (typeof roleCode === 'string' && roleCode.length > 0) {
                    client.join(`${ROLE_ROOM_PREFIX}${roleCode}`);
                }
            }

            client.data.userId = userId;
            client.data.roles = roleCodes;
            this.logger.log(
                `用户连接 realtime: userId=${userId}, client=${client.id}, roles=${roleCodes.join(',') || '-'}`,
            );
        } catch (error) {
            this.logger.warn(
                `连接认证失败: client=${client.id}, err=${(error as Error).message}`,
            );
            client.disconnect();
        }
    }

    handleDisconnect(client: Socket): void {
        const userId = client.data?.userId as string | undefined;
        if (userId) {
            this.logger.log(
                `用户断开 realtime: userId=${userId}, client=${client.id}`,
            );
        }
        // Socket.IO 会自动清理 client 加入的房间，无需手动 leave
    }
}
