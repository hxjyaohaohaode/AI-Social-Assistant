import { get, put } from './api';

export function getSystemSettings() {
  return get<Record<string, unknown>>('/settings/system');
}

export function saveSystemSettings(data: Record<string, unknown>) {
  return put<void>('/settings/system', data);
}