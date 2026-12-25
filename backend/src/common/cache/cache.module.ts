/**
 * 缓存模块（全局）
 *
 * 设计意图：
 *   - 以 @Global() 形式注册，使 CacheService 可在任何模块直接注入而无需显式 import
 *   - 注册 CacheInterceptor 为全局拦截器，自动处理 @Cacheable / @CacheEvict 装饰器
 *   - 当前实现为内存缓存（开发环境），生产环境可替换为 Redis 实现而不影响调用方
 *
 * 信息时效：截至 2026-07-20
 */
import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CacheService } from './cache.service';
import { CacheInterceptor } from './cache.interceptor';

@Global()
@Module({
    providers: [
        CacheService,
        {
            provide: APP_INTERCEPTOR,
            useClass: CacheInterceptor,
        },
    ],
    exports: [CacheService],
})
export class CacheModule { }
