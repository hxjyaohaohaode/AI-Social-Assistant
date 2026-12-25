import { SetMetadata } from '@nestjs/common';

/**
 * 权限装饰器元数据键。
 * 用于在路由处理器上标记所需的菜单/数据/操作权限。
 */
export const PERMISSIONS_KEY = 'permissions';
export const OPERATION_KEY = 'operation';

/**
 * 菜单/数据权限装饰器 — 控制页面可见性与数据范围。
 *
 * 设计意图：
 * 1. 标记路由所需的权限代码（如 'menu:ai_studio', 'data:all_accounts'）
 * 2. 与 PermissionGuard 配合，Guard 会检查用户角色是否包含所需权限
 * 3. 用户满足任意一个所需权限即通过（OR 逻辑）
 *
 * 用法示例：
 *   @RequirePermissions('menu:ai_studio')
 *   @RequirePermissions('menu:dashboard', 'menu:settings')
 *
 * 来源：NestJS RBAC 最佳实践 https://docs.nestjs.com/security/authorization
 */
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/**
 * 操作权限装饰器 — 控制可执行的操作。
 *
 * 设计意图：
 * 1. 标记路由所需的操作权限代码（如 'operation:publish_content'）
 * 2. 与 PermissionGuard 配合，Guard 会检查用户角色是否包含所需操作权限
 * 3. 用户必须拥有所有指定的操作权限才通过（AND 逻辑）
 *
 * 用法示例：
 *   @RequireOperation('publish_content')
 *   @RequireOperation('create_content', 'publish_content')
 *
 * 注意：操作权限代码传入时无需 'operation:' 前缀，装饰器会自动补全。
 */
export const RequireOperation = (...operations: string[]) =>
  SetMetadata(
    OPERATION_KEY,
    operations.map((op) => (op.startsWith('operation:') ? op : `operation:${op}`)),
  );
