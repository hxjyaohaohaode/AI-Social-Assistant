import { useAccess } from 'umi';

export function usePermission() {
  const access = useAccess();

  return {
    canAdmin: access.canAdmin,
    canOperate: access.canOperate,
    canEdit: access.canEdit,
    canAnalyze: access.canAnalyze,
    canView: access.canView,
    hasPermission: (permission: 'canAdmin' | 'canOperate' | 'canEdit' | 'canAnalyze' | 'canView') => {
      return access[permission] ?? false;
    },
  };
}
