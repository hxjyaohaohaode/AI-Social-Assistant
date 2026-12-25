import { Module, Global } from '@nestjs/common';
import { InputSanitizerService } from './input-sanitizer.service';
import { XssSanitizerInterceptor } from './xss-sanitizer.interceptor';

/**
 * 安全模块（漏洞4 修复）
 *
 * 设计意图：
 *   - 全局注册 InputSanitizerService 与 XssSanitizerInterceptor
 *   - 通过 @Global() 装饰器，使其他模块无需显式 import 即可注入净化服务
 *   - 拦截器在 main.ts 中通过 APP_INTERCEPTOR 注册为全局拦截器
 *
 * 暴露能力：
 *   - InputSanitizerService：供业务 Service 在关键路径手动调用（深度防御）
 *   - XssSanitizerInterceptor：自动净化所有 HTTP 请求的字符串入参
 *
 * 信息时效：截至 2026-07-19
 */
@Global()
@Module({
    providers: [
        InputSanitizerService,
        XssSanitizerInterceptor,
    ],
    exports: [
        InputSanitizerService,
        XssSanitizerInterceptor,
    ],
})
export class SecurityModule {}
