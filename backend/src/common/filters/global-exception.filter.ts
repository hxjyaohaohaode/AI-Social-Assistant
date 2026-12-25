/**
 * 全局异常过滤器 — 统一友好化错误响应
 *
 * 设计意图（依据《顺势而为智能体规则.md》第二章全局架构约束）：
 *   1. 所有 API 接口统一返回 { code, message, data: null } 三元组
 *   2. 对常见 HTTP 状态码做语义化友好提示，避免直接暴露内部错误细节
 *   3. 400 错误透传原始信息（业务校验信息需让用户可见）
 *   4. 结构化日志：操作类型 / 用户ID / 路径 / 错误堆栈，便于排障
 *   5. 唯一异常过滤器（2026-08-23 P2 去重）：旧 http-exception.filter.ts 已删除，
 *      全库统一由本过滤器（AppModule APP_FILTER 注册）兜底
 *
 * 信息时效：截至 2026-08-23，基于 NestJS 11 官方文档
 * 来源：https://docs.nestjs.com/exception-filters
 */
import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

/**
 * 友好化错误消息映射
 *
 * 设计意图：
 *   - 400 透传原始消息（业务校验、参数错误需让用户看到具体原因）
 *   - 401/403/404/429/500 提供友好提示，避免暴露技术细节
 *   - 超时单独处理（NestJS 默认无超时异常类型，需根据错误特征识别）
 */
const FRIENDLY_MESSAGE: Record<number, string> = {
  [HttpStatus.UNAUTHORIZED]: '登录已过期，请重新登录',
  [HttpStatus.FORBIDDEN]: '权限不足，请联系管理员',
  [HttpStatus.NOT_FOUND]: '资源不存在或已被删除',
  [HttpStatus.REQUEST_TIMEOUT]: '网络不稳定，请检查网络后重试',
  [HttpStatus.TOO_MANY_REQUESTS]: '操作过于频繁，请稍后再试',
  [HttpStatus.INTERNAL_SERVER_ERROR]: '服务开小差了，请稍后重试',
  [HttpStatus.NOT_IMPLEMENTED]: '服务暂不支持此功能',
  [HttpStatus.BAD_GATEWAY]: '网关异常，请稍后重试',
  [HttpStatus.SERVICE_UNAVAILABLE]: '服务暂时不可用，请稍后重试',
  [HttpStatus.GATEWAY_TIMEOUT]: '网络不稳定，请检查网络后重试',
};

/** 统一响应结构 */
interface UnifiedResponse {
  code: number;
  message: string;
  data: null;
  /** 仅在开发环境附带，便于前端调试 */
  detail?: string;
}

/** 判定是否为开发环境（生产环境不暴露 detail） */
const isDev = process.env.NODE_ENV !== 'production';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status = this.resolveStatus(exception);
    const message = this.resolveMessage(exception, status);
    const detail = this.resolveDetail(exception);

    // 结构化日志：操作类型 / 用户ID / 路径 / 错误堆栈
    this.logError(exception, request, status, message);

    const payload: UnifiedResponse = { code: status, message, data: null };
    if (isDev && detail) {
      payload.detail = detail;
    }

    response.status(status).json(payload);
  }

  /** 解析 HTTP 状态码 */
  private resolveStatus(exception: unknown): number {
    if (exception instanceof HttpException) {
      return exception.getStatus();
    }
    // 2026-08-23：PostgreSQL 非法 uuid 字面量（如 GET /xxx/tasks 命中 :id 路由）
    // 统一映射为 404 —— 资源按"不存在"处理，消除全站非法参数引发的 500
    if (
      exception instanceof Error &&
      /invalid input syntax for type (uuid|integer)/i.test(exception.message)
    ) {
      return HttpStatus.NOT_FOUND;
    }
    // 超时识别：axios/Node 原生超时错误通常带 code='ETIMEDOUT'/'ECONNRESET' 或 message 含 'timeout'
    if (this.isTimeoutLike(exception)) {
      return HttpStatus.REQUEST_TIMEOUT;
    }
    return HttpStatus.INTERNAL_SERVER_ERROR;
  }

  /** 解析友好化消息 */
  private resolveMessage(exception: unknown, status: number): string {
    // 400 透传原始消息（业务校验信息需让用户看到）
    if (status === HttpStatus.BAD_REQUEST) {
      const raw = this.extractRawMessage(exception);
      return raw || '请求参数有误';
    }
    // 优先使用友好消息映射
    const friendly = FRIENDLY_MESSAGE[status];
    if (friendly) return friendly;
    // 兜底：非 HttpException 时透传 Error.message（仅用于未覆盖的状态码）
    if (exception instanceof Error && exception.message) {
      return exception.message;
    }
    return '服务开小差了，请稍后重试';
  }

  /** 提取原始错误消息（用于 400 透传与日志） */
  private extractRawMessage(exception: unknown): string {
    if (exception instanceof HttpException) {
      const resp = exception.getResponse();
      if (typeof resp === 'string') return resp;
      if (resp && typeof resp === 'object') {
        const r = resp as Record<string, unknown>;
        if (Array.isArray(r['message'])) {
          return (r['message'] as unknown[]).map(String).join('; ');
        }
        if (typeof r['message'] === 'string') return r['message'];
      }
      return exception.message;
    }
    if (exception instanceof Error) return exception.message;
    return '';
  }

  /** 解析详情（仅开发环境附带） */
  private resolveDetail(exception: unknown): string {
    if (exception instanceof Error) return exception.stack || exception.message;
    return String(exception);
  }

  /** 识别超时类异常 */
  private isTimeoutLike(exception: unknown): boolean {
    if (!(exception instanceof Error)) return false;
    const code = (exception as { code?: string }).code;
    if (code === 'ETIMEDOUT' || code === 'ECONNRESET') return true;
    return /timeout/i.test(exception.message);
  }

  /** 结构化错误日志 */
  private logError(
    exception: unknown,
    request: Request,
    status: number,
    message: string,
  ): void {
    // 用户 ID 从 JWT 守卫注入的 request.user 中获取（若无则标记为 anonymous）
    const user = (request as { user?: { id?: string } }).user;
    const userId = user?.id || 'anonymous';
    const method = request.method;
    const url = request.url;
    const opType = `${method} ${url}`;
    const stack = exception instanceof Error ? exception.stack : undefined;

    // 4xx 警告级别，5xx 错误级别
    if (status >= 500) {
      this.logger.error(
        `[${opType}] user=${userId} status=${status} msg=${message}`,
        stack,
      );
    } else if (status >= 400) {
      this.logger.warn(
        `[${opType}] user=${userId} status=${status} msg=${message}`,
      );
    }
  }
}
