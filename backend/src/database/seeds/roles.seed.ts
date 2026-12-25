import { DataSource } from 'typeorm';
import { RoleEntity } from '../entities/role.entity';
import { PermissionEntity } from '../entities/permission.entity';
import { v4 as uuidv4 } from 'uuid';

/**
 * 预定义权限目录 — 与 Task 30 规格一致。
 *
 * 三类权限：
 * - menu: 菜单可见性（控制前端路由是否显示）
 * - data: 数据范围（all/own/team）
 * - operation: 操作许可（create/publish/delete/manage/review）
 *
 * 权限代码格式：type:resource（如 menu:ai_studio, operation:publish_content）
 */
const PREDEFINED_PERMISSIONS: Array<{
  code: string;
  name: string;
  module: string;
  type: 'menu' | 'data' | 'operation';
  description: string;
}> = [
  // 菜单权限
  { code: 'menu:ai_studio', name: 'AI创作中心', module: 'ai_studio', type: 'menu', description: '访问 AI 创作中心菜单' },
  { code: 'menu:matrix', name: '账号矩阵', module: 'matrix', type: 'menu', description: '访问账号矩阵菜单' },
  { code: 'menu:publish', name: '内容发布', module: 'publish', type: 'menu', description: '访问内容发布菜单' },
  { code: 'menu:dashboard', name: '数据看板', module: 'dashboard', type: 'menu', description: '访问数据看板菜单' },
  { code: 'menu:settings', name: '系统设置', module: 'settings', type: 'menu', description: '访问系统设置菜单' },
  { code: 'menu:assets', name: '素材库', module: 'assets', type: 'menu', description: '访问素材库菜单' },
  { code: 'menu:collection', name: '数据采集', module: 'collection', type: 'menu', description: '访问数据采集菜单' },
  { code: 'menu:topic_planner', name: '选题规划', module: 'topic_planner', type: 'menu', description: '访问选题规划菜单' },
  { code: 'menu:customer_service', name: '智能客服', module: 'customer_service', type: 'menu', description: '访问智能客服菜单' },
  { code: 'menu:lead_engine', name: 'AI获客引擎', module: 'lead_engine', type: 'menu', description: '访问 AI 获客引擎菜单' },
  // 数据权限
  { code: 'data:all_accounts', name: '全部账号数据', module: 'matrix', type: 'data', description: '查看所有用户的账号数据' },
  { code: 'data:own_accounts', name: '仅自己账号', module: 'matrix', type: 'data', description: '仅查看自己创建的账号数据' },
  { code: 'data:team_accounts', name: '团队账号数据', module: 'matrix', type: 'data', description: '查看团队范围内的账号数据' },
  // 操作权限
  { code: 'operation:create_content', name: '创建内容', module: 'content', type: 'operation', description: '创建新内容的权限' },
  { code: 'operation:publish_content', name: '发布内容', module: 'publish', type: 'operation', description: '发布内容到平台的权限' },
  { code: 'operation:delete_content', name: '删除内容', module: 'content', type: 'operation', description: '删除内容的权限' },
  { code: 'operation:manage_users', name: '管理用户', module: 'settings', type: 'operation', description: '管理用户和角色分配的权限' },
  { code: 'operation:manage_models', name: '管理模型配置', module: 'settings', type: 'operation', description: '管理 AI 模型配置的权限' },
  { code: 'operation:review_content', name: '审核内容', module: 'content', type: 'operation', description: '审核内容的权限' },
  // P0-04 新增权限：用于内部用户创建端点与控制器权限元数据全覆盖
  { code: 'sys:user:create', name: '创建用户(内部)', module: 'settings', type: 'operation', description: '通过 POST /admin/users 内部创建用户的权限' },
  { code: 'sys:user:read', name: '查看用户', module: 'settings', type: 'operation', description: '查看用户列表与详情的权限' },
  { code: 'chat:proxy:use', name: '使用对话代理', module: 'chat', type: 'operation', description: '调用 chat-proxy 端点的权限(P0-06 使用)' },
  { code: 'analytics:view', name: '查看分析数据', module: 'analytics', type: 'data', description: '查看 analytics/转化追踪/竞品监测等分析数据的权限' },
  { code: 'api-keys:manage', name: '管理 API 密钥', module: 'settings', type: 'operation', description: '管理平台 API 密钥的权限' },
  { code: 'system:admin', name: '系统管理', module: 'settings', type: 'operation', description: '系统级管理操作权限(cookie-bridge 等基础设施)' },
  // P0-04.5: 补充控制器方法级权限码 — 确保 seed 与控制器 @RequirePermissions 声明完全对齐
  { code: 'audit.view', name: '查看审计日志', module: 'audit', type: 'operation', description: '查询审计日志与实体/用户变更历史' },
  { code: 'audit.export', name: '导出审计日志', module: 'audit', type: 'operation', description: '导出审计日志为 CSV/JSON' },
  { code: 'settings.role_manage', name: '管理角色', module: 'settings', type: 'operation', description: '创建/更新/删除角色与分配角色权限(RBAC 控制器)' },
  { code: 'settings.user_manage', name: '管理用户角色', module: 'settings', type: 'operation', description: '分配/撤销用户角色与查询用户权限(RBAC 控制器)' },
  { code: 'review.approve', name: '审核通过', module: 'review', type: 'operation', description: '人工审核通过内容' },
  { code: 'review.reject', name: '审核驳回', module: 'review', type: 'operation', description: '人工审核驳回内容' },
  { code: 'review.regenerate', name: '打回重生成', module: 'review', type: 'operation', description: '打回内容并触发生成修改指导(ReviewController 方法级)' },
  { code: 'content.create', name: '创建内容', module: 'content', type: 'operation', description: '创建新内容条目(ContentController 方法级)' },
  { code: 'content.edit', name: '编辑内容', module: 'content', type: 'operation', description: '更新已有内容条目(ContentController 方法级)' },
  { code: 'content.delete', name: '删除内容', module: 'content', type: 'operation', description: '删除内容条目(ContentController 方法级)' },
  { code: 'smart_asset.upload', name: '上传素材', module: 'assets', type: 'operation', description: '上传素材到智能素材库(SmartAssetController 方法级)' },
  { code: 'smart_asset.edit', name: '编辑素材', module: 'assets', type: 'operation', description: '更新智能素材库中的素材' },
  { code: 'smart_asset.delete', name: '删除素材', module: 'assets', type: 'operation', description: '软删除智能素材库中的素材' },
];

/**
 * 预定义角色 — 与 Task 30 规格一致。
 *
 * 角色：super_admin / admin / operator / creator / viewer
 * permissions 字段存储权限代码数组（string[]），super_admin 使用 ["*"] 表示全部权限
 */
const PREDEFINED_ROLES: Array<{
  id: string;
  name: string;
  code: string;
  description: string;
  permissions: string[];
}> = [
  {
    id: uuidv4(),
    name: '超级管理员',
    code: 'super_admin',
    description: '超级管理员，拥有全部权限',
    permissions: ['*'],
  },
  {
    id: uuidv4(),
    name: '管理员',
    code: 'admin',
    description: '系统管理员，管理用户、内容和配置',
    permissions: [
      'menu:ai_studio', 'menu:matrix', 'menu:publish', 'menu:dashboard', 'menu:settings',
      'menu:assets', 'menu:collection', 'menu:topic_planner', 'menu:customer_service', 'menu:lead_engine',
      // P0-04: 补充 data:own_accounts 作为基线已认证权限，确保 admin 可访问受保护的只读端点
      'data:all_accounts', 'data:own_accounts',
      'operation:create_content', 'operation:publish_content', 'operation:delete_content',
      'operation:manage_users', 'operation:manage_models', 'operation:review_content',
      // P0-04 新增权限：admin 可创建用户、管理 API 密钥、系统管理、查看分析与用户列表
      'sys:user:create', 'sys:user:read', 'api-keys:manage', 'system:admin',
      'analytics:view', 'chat:proxy:use',
      // P0-04.5: 补充控制器方法级权限码 — admin 拥有全部操作权限
      'audit.view', 'audit.export',
      'settings.role_manage', 'settings.user_manage',
      'review.approve', 'review.reject', 'review.regenerate',
      'content.create', 'content.edit', 'content.delete',
      'smart_asset.upload', 'smart_asset.edit', 'smart_asset.delete',
    ],
  },
  {
    id: uuidv4(),
    name: '运营',
    code: 'operator',
    description: '运营人员，管理内容和发布',
    permissions: [
      'menu:ai_studio', 'menu:matrix', 'menu:publish', 'menu:dashboard',
      'menu:assets', 'menu:collection', 'menu:topic_planner', 'menu:customer_service', 'menu:lead_engine',
      // P0-04: 补充 data:own_accounts 作为基线已认证权限
      'data:team_accounts', 'data:own_accounts',
      'operation:create_content', 'operation:publish_content', 'operation:review_content',
      // P0-04 新增权限：operator 可查看用户列表、查看分析、使用 chat proxy
      'sys:user:read', 'analytics:view', 'chat:proxy:use',
      // P0-04.5: 补充控制器方法级权限码 — operator 可审核内容、管理内容与素材
      'audit.view',
      'review.approve', 'review.reject', 'review.regenerate',
      'content.create', 'content.edit', 'content.delete',
      'smart_asset.upload', 'smart_asset.edit', 'smart_asset.delete',
    ],
  },
  {
    id: uuidv4(),
    name: '创作者',
    code: 'creator',
    description: '内容创作者，创建和管理自己的内容',
    permissions: [
      'menu:ai_studio', 'menu:dashboard', 'menu:assets', 'menu:topic_planner',
      'data:own_accounts',
      'operation:create_content',
      // P0-04 新增权限：creator 可使用 chat proxy、查看分析
      'chat:proxy:use', 'analytics:view',
      // P0-04.5: 补充控制器方法级权限码 — creator 可创建/编辑内容与上传/编辑素材
      'content.create', 'content.edit',
      'smart_asset.upload', 'smart_asset.edit',
    ],
  },
  {
    id: uuidv4(),
    name: '查看者',
    code: 'viewer',
    description: '只读用户，仅查看权限',
    permissions: [
      'menu:dashboard',
      'data:own_accounts',
      // P0-04 新增权限：viewer 可查看分析数据
      'analytics:view',
    ],
  },
];

/**
 * 种子权限目录与预定义角色（幂等 upsert，2026-08-23 P2）。
 *
 * 此前实现"仅表空时执行一次"，导致存量环境升级后拿不到新增权限码
 * （如 sys:user:create、audit.view 等），必须手工修数据。现改为：
 *   1. 权限目录逐条按 code 判断：存在即跳过，缺失则插入
 *   2. 角色逐个按 code 判断：不存在则创建；已存在则合并（merge）新增权限码，
 *      已有权限不被移除；super_admin 的 ["*"] 通配保持不变
 * 重复执行安全，可随每次启动/seed 脚本运行。
 */
export const seedRoles = async (dataSource: DataSource): Promise<void> => {
  const roleRepo = dataSource.getRepository(RoleEntity);
  const permissionRepo = dataSource.getRepository(PermissionEntity);

  // 1) 权限目录逐条 upsert：存在跳过、不存在插入
  const existingPerms = await permissionRepo.find();
  const existingPermCodes = new Set(existingPerms.map((p) => p.code));
  const missingPerms = PREDEFINED_PERMISSIONS.filter((p) => !existingPermCodes.has(p.code));
  if (missingPerms.length > 0) {
    await permissionRepo.save(missingPerms.map((p) => permissionRepo.create(p)));
  }

  // 2) 角色逐个 upsert：不存在创建；存在则合并新增权限码
  for (const roleDef of PREDEFINED_ROLES) {
    const existingRole = await roleRepo.findOne({ where: { code: roleDef.code } });
    if (!existingRole) {
      await roleRepo.save(roleRepo.create(roleDef));
      continue;
    }
    // super_admin 持有 "*" 通配符，无需合并具体权限码
    if ((existingRole.permissions ?? []).includes('*')) {
      continue;
    }
    const currentCodes: string[] = Array.isArray(existingRole.permissions)
      ? [...existingRole.permissions]
      : [];
    const merged = Array.from(new Set([...currentCodes, ...roleDef.permissions]));
    if (merged.length !== currentCodes.length || merged.some((c) => !currentCodes.includes(c))) {
      existingRole.permissions = merged;
      await roleRepo.save(existingRole);
    }
  }
};
