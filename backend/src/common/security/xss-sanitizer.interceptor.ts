import {
    Injectable,
    NestInterceptor,
    ExecutionContext,
    CallHandler,
    Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { InputSanitizerService } from './input-sanitizer.service';

/**
 * XSS 净化全局拦截器（漏洞4 修复）
 *
 * 设计意图：
 *   - 在请求到达 Controller 与 ValidationPipe 之前，对所有字符串入参自动净化
 *   - 净化范围：request.body、request.query、request.params
 *   - 净化策略：移除危险 HTML 标签 + 实体编码 + SQL 注入检测
 *
 * 执行顺序说明（NestJS 请求生命周期）：
 *   Middleware → Guard → Interceptor(before) → Pipe → Controller
 *   本拦截器在 Pipe 之前执行，确保 ValidationPipe 看到的是已净化的输入。
 *
 * 跳过净化的场景：
 *   - 文件上传（multipart/form-data）：buffer 字段不参与净化
 *   - 密码字段：可能包含特殊字符（< > &），实体编码会破坏 bcrypt 比较
 *   - 富文本字段（如 HTML 编辑器内容）：业务层需保留原始 HTML（前端用 DOMPurify 渲染）
 *
 * 性能考量：
 *   - 字符串替换与正则匹配均为 O(n)，对常规请求体（<100KB）影响可忽略
 *   - 大文件上传走 multipart，不经过此拦截器的字符串处理路径
 *
 * 信息时效：截至 2026-07-19
 */
@Injectable()
export class XssSanitizerInterceptor implements NestInterceptor {
    private readonly logger = new Logger(XssSanitizerInterceptor.name);

    /**
     * 不参与净化的请求字段名集合。
     *
     * 设计意图：
     *   - file/buffer：文件二进制数据，非字符串
     *   - password*：密码字段可能包含特殊字符（< > &），实体编码会破坏 bcrypt 比较
     *   - content/markdown/html：富文本字段，业务层需保留原始字符（前端渲染层负责 XSS 防御）
     */
    static readonly SKIP_FIELDS: ReadonlySet<string> = new Set([
        'file',
        'buffer',
        'password',
        'passwordHash',
        'oldPassword',
        'newPassword',
        'confirmPassword',
        'content',
        'markdown',
        'html',
        'rawContent',
    ]);

    constructor(private readonly sanitizer: InputSanitizerService) { }

    intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
        const request = context.switchToHttp().getRequest();

        // 仅处理 HTTP 请求（跳过 WS 与 RPC）
        if (!request || typeof request !== 'object') {
            return next.handle();
        }

        const skipFields = XssSanitizerInterceptor.SKIP_FIELDS;

        // 净化 body（POST/PUT/PATCH 请求体）
        // 2026-08-22：改为原地净化（sanitizeObjectInPlace）——Express 5 中
        // request.query 为 getter-only，整体赋值会抛 TypeError 使所有请求 500。
        if (request.body && typeof request.body === 'object') {
            try {
                this.sanitizer.sanitizeObjectInPlace(request.body, true, skipFields);
            } catch (err) {
                this.logger.warn(`Body 净化失败: ${(err as Error).message}`);
                throw err;
            }
        }

        // 净化 query（GET 查询参数）
        if (request.query && typeof request.query === 'object') {
            try {
                this.sanitizer.sanitizeObjectInPlace(request.query, true, skipFields);
            } catch (err) {
                this.logger.warn(`Query 净化失败: ${(err as Error).message}`);
                throw err;
            }
        }

        // 净化 params（路径参数）
        if (request.params && typeof request.params === 'object') {
            try {
                this.sanitizer.sanitizeObjectInPlace(request.params, true, skipFields);
            } catch (err) {
                this.logger.warn(`Params 净化失败: ${(err as Error).message}`);
                throw err;
            }
        }

        return next.handle();
    }
}
