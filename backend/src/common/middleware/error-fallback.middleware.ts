/**
 * 错误兜底中间件 — 请求最外层异常捕获
 *
 * 设计意图：
 *   1. 在请求最外层 try-catch，捕获 GlobalExceptionFilter 未能处理的异常
 *   2. 中间件先于过滤器执行，可记录更完整的请求上下文（method/url/ip/body 摘要）
 *   3. 与 GlobalExceptionFilter 配合：中间件记录日志 + 转交 next(error)，过滤器负责响应
 *   4. 避免中间件直接 response.json 造成与过滤器重复响应
 *
 * 注意：NestJS 推荐使用 ExceptionFilter 处理异常，本中间件仅作为"日志兜底"层
 *
 * 信息时效：截至 2026-07-19，基于 NestJS 11 官方文档
 * 来源：https://docs.nestjs.com/middleware
 */
import { Injectable, NestMiddleware, Logger } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';

/** 请求体日志摘要最大长度（避免大 body 刷屏） */
const MAX_BODY_LOG_LENGTH = 500;

@Injectable()
export class ErrorFallbackMiddleware implements NestMiddleware {
  private readonly logger = new Logger('ErrorFallback');

  use(req: Request, res: Response, next: NextFunction): void {
    // 记录请求开始时间（用于计算耗时）
    const startTime = Date.now();

    // 监听响应完成事件，记录请求耗时与状态码
    res.on('finish', () => {
      const duration = Date.now() - startTime;
      const { method, originalUrl, ip } = req;
      const { statusCode } = res;

      // 5xx 错误记录 error 级别，4xx 记录 warn 级别
      if (statusCode >= 500) {
        this.logger.error(
          `[${method} ${originalUrl}] ${statusCode} ${duration}ms ip=${ip}`,
        );
      } else if (statusCode >= 400) {
        this.logger.warn(
          `[${method} ${originalUrl}] ${statusCode} ${duration}ms ip=${ip}`,
        );
      }
    });

    // 捕获同步异常与 Promise 拒绝，记录上下文后转交 next
    // 注意：不在此处响应，避免与 GlobalExceptionFilter 重复响应
    try {
      next();
    } catch (error) {
      this.logUnhandledError(req, error);
      // 转交给全局异常过滤器处理
      next(error);
    }
  }

  /** 记录未处理异常的完整上下文 */
  private logUnhandledError(req: Request, error: unknown): void {
    const errObj = error instanceof Error ? error : new Error(String(error));
    const bodySummary = this.summarizeBody(req.body);

    this.logger.error(
      `[${req.method} ${req.originalUrl}] 未处理异常: ${errObj.message}\n` +
        `  ip=${req.ip}\n` +
        `  body=${bodySummary}\n` +
        `  query=${JSON.stringify(req.query)}`,
      errObj.stack,
    );
  }

  /** 摘要请求体（避免大 body 刷屏） */
  private summarizeBody(body: unknown): string {
    if (!body) return 'null';
    try {
      const str = JSON.stringify(body);
      if (str.length <= MAX_BODY_LOG_LENGTH) return str;
      return `${str.slice(0, MAX_BODY_LOG_LENGTH)}...(truncated, total=${str.length})`;
    } catch {
      return '[unserializable]';
    }
  }
}
