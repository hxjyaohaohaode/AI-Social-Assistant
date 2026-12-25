import { get } from './api';

export interface SearchResult {
  contents: Array<{ id: string; title: string; type: string }>;
  accounts: Array<{ id: string; name: string; platform: string }>;
  collected: Array<{ id: string; title: string; platform: string }>;
}

export function globalSearch(keyword: string) {
  return get<SearchResult>('/search', { params: { keyword } });
}