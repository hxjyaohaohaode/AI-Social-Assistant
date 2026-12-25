import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AuditLogService } from '../audit/audit-log.service';
import { AUDIT_LOG_KEY, AuditLogMetadata } from '../decorators/audit-log.decorator';
import type { AuditAction } from '../entities/audit-log.entity';

const CUD_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

/**
 * 审计日志拦截器
 *
 * 设计意图：
 *   1. 拦截所有 CUD（Create/Update/Delete）请求
 *   2. 优先使用 @AuditLog() 装饰器声明的 action 与 entityType
 *      未声明时退回到根据 HTTP 方法 + URL 的自动推断
 *   3. 自动从 JWT user 中提取 userId
 *   4. 响应成功后异步写入 audit_log 表（失败仅记日志，不阻塞主流程）
 *
 * 降级策略：
 *   - AuditLogService 未注入时（如启动早期），仅输出 console 日志
 *   - 持久化失败时仅记录错误，不影响业务响应
 *
 * 信息时效：截至 2026-07-19
 */
@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger('AuditLog');

  constructor(
    @Optional()
    private readonly auditLogService?: AuditLogService,
    @Optional()
    private readonly reflector?: Reflector,
  ) { }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest();
    const { method } = request;

    if (!CUD_METHODS.includes(method.toUpperCase())) {
      return next.handle();
    }

    const user = request.user;
    const userId = user?.id || 'anonymous';
    const ip = request.ip || request.headers['x-forwarded-for'] || 'unknown';
    const userAgent = request.headers['user-agent'] || '';
    const url = request.url;
    const now = new Date().toISOString();

    // 优先读取 @AuditLog 装饰器元数据
    const decoratorMeta = this.reflector?.getAllAndOverride<AuditLogMetadata>(AUDIT_LOG_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // 装饰器声明优先，否则从 URL 推断
    const action: AuditAction | null = decoratorMeta?.action
      ?? AuditLogService.inferAction(method, url);
    const { entityType: inferredEntityType, entityId } = AuditLogService.extractEntityFromUrl(url);
    const entityType: string = decoratorMeta?.entityType ?? inferredEntityType;

    return next.handle().pipe(
      tap({
        next: (responseData: unknown) => {
          this.logger.log(
            JSON.stringify({
              userId, ip, method, url, timestamp: now,
              operation: `${method} ${url}`,
            }),
          );

          if (this.auditLogService && action) {
            const responseId = this.extractResponseId(responseData) || entityId;
            const finalEntityId = String(responseId ?? 'unknown');
            const afterData = this.sanitizeResponseData(responseData);

            void this.auditLogService.record({
              userId,
              action,
              entityType,
              entityId: finalEntityId,
              afterData,
              ip: String(ip),
              userAgent: String(userAgent),
            });
          }
        },
      }),
    );
  }

  /** 从响应数据中提取 id 字段（兼容 {id} / {data: {id}} 两种包装格式） */
  private extractResponseId(data: unknown): string | undefined {
    if (!data || typeof data !== 'object') return undefined;
    const obj = data as Record<string, unknown>;
    if (typeof obj.id === 'string' || typeof obj.id === 'number') {
      return String(obj.id);
    }
    const nested = obj.data;
    if (nested && typeof nested === 'object') {
      const nestedObj = nested as Record<string, unknown>;
      if (typeof nestedObj.id === 'string' || typeof nestedObj.id === 'number') {
        return String(nestedObj.id);
      }
    }
    return undefined;
  }

  /**
   * 清理响应数据，避免审计日志过大
   * - 移除可能包含敏感信息的字段（password, token, secret）
   * - 限制数据大小（最多 50 个字段）
   */
  private sanitizeResponseData(data: unknown): Record<string, unknown> | null {
    if (!data || typeof data !== 'object') return null;
    try {
      const SENSITIVE_KEYS = ['password', 'token', 'secret', 'apiKey', 'privateKey'];
      const MAX_FIELDS = 50;
      const result: Record<string, unknown> = {};
      const entries = Object.entries(data as Record<string, unknown>);
      let count = 0;
      for (const [key, value] of entries) {
        if (count >= MAX_FIELDS) break;
        if (SENSITIVE_KEYS.some((sk) => key.toLowerCase().includes(sk.toLowerCase()))) {
          result[key] = '[REDACTED]';
        } else {
          result[key] = value;
        }
        count++;
      }
      return result;
    } catch {
      return null;
    }
  }
}
