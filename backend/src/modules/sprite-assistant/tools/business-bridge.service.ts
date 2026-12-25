import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';

/**
 * 业务模块桥接服务（备用方案）
 *
 * 设计意图：
 * - 当工具需要跨模块访问业务 Service 但又不想引入强依赖时使用
 * - 主路径仍是 ToolsInitializer 直接注入业务 Service（类型安全）
 * - 本服务仅在动态场景或工具降级时使用
 *
 * 局限性声明：
 * - ModuleRef.get 只能获取当前模块树可见的 provider
 * - 若 sprite-assistant.module 未 import 对应业务模块，本服务返回 null
 */
@Injectable()
export class BusinessBridgeService {
    private readonly logger = new Logger(BusinessBridgeService.name);

    constructor(private readonly moduleRef: ModuleRef) { }

    /**
     * 动态获取业务 Service
     * @param serviceName Service 类名（如 'ContentService'）
     * @returns Service 实例或 null（不可用时）
     */
    async get<T>(serviceName: string): Promise<T | null> {
        try {
            return await this.moduleRef.get<T>(serviceName as never);
        } catch (err) {
            this.logger.debug(`Service ${serviceName} 不可用: ${(err as Error).message}`);
            return null;
        }
    }

    /** 同步获取（仅限请求作用域外的 singleton service） */
    getSync<T>(serviceName: string): T | null {
        try {
            return this.moduleRef.get<T>(serviceName as never);
        } catch {
            return null;
        }
    }
}
