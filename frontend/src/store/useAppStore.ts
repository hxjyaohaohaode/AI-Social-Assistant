import { create } from 'zustand';

interface AppState {
  globalSearchKeyword: string;
  setGlobalSearchKeyword: (keyword: string) => void;
}

export const useAppStore = create<AppState>((set) => ({
  globalSearchKeyword: '',

  setGlobalSearchKeyword: (keyword: string) => set({ globalSearchKeyword: keyword }),
}));