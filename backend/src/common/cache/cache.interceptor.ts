/**
 * 缓存拦截器
 *
 * 设计意图：
 *   - 读取 @Cacheable / @CacheEvict 元数据，在方法执行前后执行缓存读写
 *   - 支持 '{argName}' 占位符：从方法参数名或位置索引中提取值拼接成缓存 key
 *   - @Cacheable 命中缓存时直接返回，未命中时执行方法并写入缓存
 *   - @CacheEvict 在方法执行后（或前）清除指定模式的缓存
 *
 * 局限性：
 *   - 仅对 Controller 方法生效（拦截器只拦截 HTTP 请求）
 *   - 缓存命中时跳过方法体执行，注意不要在缓存方法中包含副作用（如日志写入）
 *
 * 信息时效：截至 2026-07-20
 */
import {
    Injectable,
    NestInterceptor,
    ExecutionContext,
    CallHandler,
    Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import { CacheService } from '../cache/cache.service';
import {
    CACHEABLE_KEY,
    CACHE_EVICT_KEY,
    CacheableOptions,
    CacheEvictOptions,
} from '../decorators/cache.decorator';

/** 默认 TTL：5 分钟 */
const DEFAULT_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class CacheInterceptor implements NestInterceptor {
    private readonly logger = new Logger(CacheInterceptor.name);

    constructor(
        private readonly reflector: Reflector,
        private readonly cacheService: CacheService,
    ) { }

    intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
        const cacheable = this.reflector.get<CacheableOptions>(
            CACHEABLE_KEY,
            context.getHandler(),
        );
        const evict = this.reflector.get<CacheEvictOptions>(
            CACHE_EVICT_KEY,
            context.getHandler(),
        );

        // 既未标记 @Cacheable 也未标记 @CacheEvict，直接放行
        if (!cacheable && !evict) {
            return next.handle();
        }

        const args = context.getArgs?.() ?? [];
        // 缓存 key 需要类名+方法名+模板渲染后的 key 拼接，避免不同方法同 key 冲突
        const methodScope = `${context.getClass()?.name ?? 'Unknown'}:${context.getHandler()?.name ?? 'anonymous'}`;

        // 命中缓存直接返回
        if (cacheable) {
            const renderedKey = this.renderKey(cacheable.key, args, context);
            let fullKey = `${methodScope}:${renderedKey}`;
            // actorScope 安全隔离（2026-08-23 P2）：key 追加请求用户 ID，
            // 防止全局 key 下 A 用户命中 B 用户数据（越权泄露）
            if (cacheable.actorScope) {
                fullKey = `${fullKey}:actor:${this.resolveActorId(context)}`;
            }
            const ttl = cacheable.ttl ?? DEFAULT_TTL_MS;
            const cached = this.cacheService.get<unknown>(fullKey);
            if (cached !== null) {
                this.logger.debug?.(`缓存命中 key=${fullKey}`);
                return of(cached);
            }

            // 未命中：执行方法并将结果写入缓存
            return next.handle().pipe(
                tap((result) => {
                    try {
                        this.cacheService.set(fullKey, result, ttl);
                    } catch (err) {
                        this.logger.warn?.(`缓存写入失败 key=${fullKey} err=${(err as Error).message}`);
                    }
                }),
            );
        }

        // 仅 @CacheEvict
        if (evict) {
            const renderedKey = this.renderKey(evict.key, args, context);
            const fullKey = `${methodScope}:${renderedKey}`;

            if (evict.beforeInvocation) {
                this.cacheService.clear(fullKey);
            }

            return next.handle().pipe(
                tap(() => {
                    if (!evict.beforeInvocation) {
                        this.cacheService.clear(fullKey);
                    }
                }),
            );
        }

        return next.handle();
    }

    /**
     * 解析当前请求用户 ID（actorScope 隔离用）。
     * 未登录/匿名请求统一落到 'anonymous' 桶——全局 CacheInterceptor 仅处理
     * @Cacheable 标注的读接口，匿名桶可接受；敏感数据请同时叠加认证 Guard。
     */
    private resolveActorId(context: ExecutionContext): string {
        const request = context.switchToHttp()?.getRequest<{ user?: { id?: string } }>();
        const id = request?.user?.id;
        return id !== undefined && id !== null && `${id}`.length > 0 ? `${id}` : 'anonymous';
    }

    /**
     * 渲染 key 模板：将 '{argName}' 替换为对应参数值。
     *
     * 参数查找顺序：
     *   1. 按参数名查找（通过反射获取参数名，需 tsconfig 开启 emitDecoratorMetadata，但更可靠是用 class-validator 的 @Body/@Param 等装饰器）
     *   2. 由于拦截器内拿不到参数名，简化实现：仅支持 '{0}' '{1}' 位置索引
     *   3. 若模板无占位符，直接返回原字符串
     *
     * 设计取舍：完整的 SpEL 实现需要引入 reflect-metadata + 参数名解析，过度复杂；
     *           实际业务中位置索引已能满足 90% 场景，复杂 key 由调用方自行构造。
     */
    private renderKey(template: string, args: unknown[], context: ExecutionContext): string {
        if (!template.includes('{')) {
            return template;
        }

        // 支持位置索引：{0} {1} {2}
        let rendered = template.replace(/\{(\d+)\}/g, (_, idx: string) => {
            const i = parseInt(idx, 10);
            return args[i] !== undefined ? String(args[i]) : '';
        });

        // 支持从 request 中提取常用字段：{userId} {id} {param} {query}
        const request = context.switchToHttp()?.getRequest<Record<string, unknown>>();
        if (request) {
            const user = request.user as { id?: string } | undefined;
            const params = request.params as Record<string, string> | undefined;
            const query = request.query as Record<string, string> | undefined;
            rendered = rendered
                .replace(/\{userId\}/g, user?.id ?? '')
                .replace(/\{param:([^}]+)\}/g, (_, name: string) => params?.[name] ?? '')
                .replace(/\{query:([^}]+)\}/g, (_, name: string) => query?.[name] ?? '');
        }

        return rendered;
    }
}
