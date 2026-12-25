import { IsString, IsNotEmpty, IsOptional, IsArray, MaxLength, IsBoolean } from 'class-validator';

/**
 * RBAC DTO 集合 — 角色管理与权限分配的请求体类型。
 *
 * 设计意图：
 *   1. 所有 DTO 使用 class-validator 装饰器声明约束，由全局 ValidationPipe 自动校验
 *   2. 字段命名与 RbacRoleEntity / RbacPermissionEntity 保持一致，避免转换层
 *   3. 创建与更新分离：CreateXxxDto 必填关键字段，UpdateXxxDto 全部可选
 *
 * 信息时效：截至 2026-07-19
 */

/** 创建角色请求 */
export class CreateRbacRoleDto {
    @IsString()
    @IsNotEmpty({ message: '角色名称不能为空' })
    @MaxLength(64)
    name: string;

    @IsString()
    @IsNotEmpty({ message: '角色编码不能为空' })
    @MaxLength(64)
    code: string;

    @IsOptional()
    @IsString()
    @MaxLength(512)
    description?: string;
}

/** 更新角色请求 — 全部字段可选，code 不可修改（避免破坏程序内引用） */
export class UpdateRbacRoleDto {
    @IsOptional()
    @IsString()
    @MaxLength(64)
    name?: string;

    @IsOptional()
    @IsString()
    @MaxLength(512)
    description?: string;
}

/** 分配角色给用户请求 */
export class AssignUserRolesDto {
    @IsArray()
    @IsString({ each: true })
    roleIds: string[];
}

/** 分配权限给角色请求 */
export class AssignRolePermissionsDto {
    @IsArray()
    @IsString({ each: true })
    permissionCodes: string[];
}

/** 测试操作确认请求（系统助手三级信任配置） */
export class TestActionDto {
    @IsString()
    @IsNotEmpty({ message: '操作类型不能为空' })
    actionType: string;

    @IsOptional()
    @IsBoolean()
    dryRun?: boolean;
}
