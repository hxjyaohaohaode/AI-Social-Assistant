import { get, post, put, del } from './api';
import type { UserInfo } from '@/types/api';

export function getUsers(params?: { page?: number; limit?: number }) {
  return get<{ items: UserInfo[]; total: number }>('/users', { params });
}

export function getUser(id: string) {
  return get<UserInfo>(`/users/${id}`);
}

export function createUser(data: {
  username: string;
  email: string;
  password: string;
  displayName?: string;
  roleIds?: string[];
}) {
  return post<UserInfo>('/users', data);
}

export function updateUser(id: string, data: { displayName?: string; email?: string; isActive?: boolean }) {
  return put<UserInfo>(`/users/${id}`, data);
}

export function deleteUser(id: string) {
  return del(`/users/${id}`);
}

export function assignRoles(userId: string, roleIds: string[]) {
  return put(`/users/${userId}/roles`, { roleIds });
}
