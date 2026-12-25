/**
 * RBAC 权限体系前端类型定义。
 *
 * 与后端 RoleService 的响应类型保持一致。
 * 后端来源：backend/src/modules/auth/role.service.ts
 */

/**
 * 角色信息（列表/详情）。
 */
export interface RoleInfo {
  id: string;
  name: string;
  code: string;
  description: string;
  permissions: string[];
  createdAt: string;
}

/**
 * 权限信息（权限目录）。
 */
export interface PermissionInfo {
  id: string;
  code: string;
  name: string;
  module: string;
  type: 'menu' | 'data' | 'operation';
  description: string;
  createdAt: string;
}

/**
 * 用户简要信息（角色管理用）。
 */
export interface UserBrief {
  id: string;
  username: string;
  email: string;
  displayName: string;
  isActive: boolean;
  roles: string[];
}

/**
 * 权限按模块分组（用于前端权限树渲染）。
 */
export interface PermissionGroup {
  module: string;
  moduleLabel: string;
  permissions: PermissionInfo[];
}

/**
 * 权限类型标签映射。
 */
export const PERMISSION_TYPE_LABELS: Record<PermissionInfo['type'], string> = {
  menu: '菜单权限',
  data: '数据权限',
  operation: '操作权限',
};

/**
 * 模块标签映射。
 */
export const MODULE_LABELS: Record<string, string> = {
  ai_studio: 'AI创作中心',
  matrix: '账号矩阵',
  publish: '内容发布',
  dashboard: '数据看板',
  settings: '系统设置',
  assets: '素材库',
  collection: '数据采集',
  topic_planner: '选题规划',
  customer_service: '智能客服',
  lead_engine: 'AI获客引擎',
  content: '内容管理',
};
