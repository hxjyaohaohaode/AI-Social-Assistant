import { get, post, put, del } from './api';
import type { RoleInfo, PermissionInfo, UserBrief } from '@/types/rbac';

/**
 * RBAC 权限管理 API 服务。
 *
 * 对应后端端点：
 * - GET    /auth/roles              角色列表
 * - POST   /auth/roles              创建角色
 * - PUT    /auth/roles/:id          更新角色
 * - DELETE /auth/roles/:id          删除角色
 * - GET    /auth/roles/:id/permissions  获取角色权限
 * - PUT    /auth/roles/:id/permissions  更新角色权限
 * - GET    /auth/roles/:id/users    获取角色下用户
 * - PUT    /auth/roles/:id/users    分配用户到角色
 * - GET    /auth/users              用户列表
 * - PUT    /auth/users/:id/roles    分配角色给用户
 * - GET    /auth/permissions        所有权限列表
 */

// ── 角色管理 ──

export function getRoles() {
  return get<RoleInfo[]>('/auth/roles');
}

export function getRole(id: string) {
  return get<RoleInfo>(`/auth/roles/${id}`);
}

export function createRole(data: {
  name: string;
  code: string;
  description?: string;
  permissions?: string[];
}) {
  return post<RoleInfo>('/auth/roles', data);
}

export function updateRole(id: string, data: {
  name?: string;
  description?: string;
  permissions?: string[];
}) {
  return put<RoleInfo>(`/auth/roles/${id}`, data);
}

export function deleteRole(id: string) {
  return del<{ message: string }>(`/auth/roles/${id}`);
}

// ── 角色权限 ──

export function getRolePermissions(id: string) {
  return get<{ permissions: string[] }>(`/auth/roles/${id}/permissions`);
}

export function updateRolePermissions(id: string, permissions: string[]) {
  return put<{ permissions: string[] }>(`/auth/roles/${id}/permissions`, { permissions });
}

// ── 角色用户 ──

export function getRoleUsers(id: string) {
  return get<{ items: UserBrief[] }>(`/auth/roles/${id}/users`);
}

export function assignRoleUsers(id: string, userIds: string[]) {
  return put<{ message: string }>(`/auth/roles/${id}/users`, { userIds });
}

// ── 用户管理 ──

export function getRbacUsers(params?: { page?: number; limit?: number }) {
  return get<{ items: UserBrief[]; total: number }>('/auth/users', { params });
}

export function assignUserRoles(userId: string, roleIds: string[]) {
  return put<UserBrief>(`/auth/users/${userId}/roles`, { roleIds });
}

// ── 权限目录 ──

export function getPermissions() {
  return get<{ items: PermissionInfo[] }>('/auth/permissions');
}
