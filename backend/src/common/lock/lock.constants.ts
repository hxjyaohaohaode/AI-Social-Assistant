/**
 * Redis 客户端注入 token
 *
 * 独立抽取为常量文件，避免 lock.module.ts 与 distributed-lock.service.ts 之间
 * 形成"模块导入服务、服务导入模块导出的 token"的循环依赖。
 *
 * NestJS 依赖注入容器在扫描阶段会检测到这种循环引用并抛出
 * CircularDependencyException，即使 TypeScript 层面编译通过。
 */
export const REDIS_CLIENT = 'REDIS_CLIENT';
