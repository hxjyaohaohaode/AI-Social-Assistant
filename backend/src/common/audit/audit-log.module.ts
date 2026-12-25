import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogEntity } from '../entities/audit-log.entity';
import { AuditLogService } from './audit-log.service';
import { AuditLogController } from './audit-log.controller';
import { UsersModule } from '../../modules/users/users.module';

/**
 * 审计日志模块
 *
 * 设计意图：
 *   1. 注册 AuditLogEntity / AuditLogService / AuditLogController
 *   2. 导出 AuditLogService 供全局使用（interceptor、controller、service）
 *   3. 导入 UsersModule 以获取 PermissionGuard（审计日志接口需 audit.view/audit.export 权限）
 *   4. 与 AuditLogInterceptor 配合，自动持久化 CUD 操作的审计日志
 *
 * 信息时效：截至 2026-07-19
 */
@Module({
    imports: [
        TypeOrmModule.forFeature([AuditLogEntity]),
        // 导入 UsersModule 以使用 PermissionGuard（依赖 RbacService）
        UsersModule,
    ],
    controllers: [AuditLogController],
    providers: [AuditLogService],
    exports: [AuditLogService, TypeOrmModule],
})
export class AuditLogModule { }
