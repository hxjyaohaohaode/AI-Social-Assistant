import React, { useCallback, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { Input, Dropdown, Avatar, Space, AutoComplete, Badge } from 'antd';
import { SearchOutlined, UserOutlined, LogoutOutlined, SettingOutlined, BellOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { AppInitialState } from '@/access';
import type { SearchResult } from '@/services/search';
import { globalSearch } from '@/services/search';
import { useAuthStore } from '@/store/useAuthStore';
import { useWebSocketStore } from '@/store/useWebSocketStore';

/**
 * P1-08: useModel 类型补丁
 *
 * Umi Max 类型定义缺陷:
 *   - @umijs/max 的 index.d.ts 通过 `export * from '@@/exports'` 重导出 useModel
 *   - 但 @@/exports 是 Umi 运行时别名(指向 src/.umi/exports.ts),tsconfig 无法静态解析
 *   - 导致 TypeScript 认为 @umijs/max 没有导出 useModel
 *
 * 解决方案:
 *   - 运行时 useModel 由 .umi/plugin-model 注入,确实可用
 *   - 此处用 @ts-ignore 忽略导入错误,再用类型断言补充返回值类型(避免 any)
 *
 * 来源: tsconfig.json paths 将 @umijs/max 映射到 node_modules/umi
 *        node_modules/umi/index.d.ts:2 `export * from '@@/exports'`(@ts-ignore)
 *        src/.umi/exports.ts:9 `export { Provider, useModel } from .../plugin-model`
 *        .umi/plugin-access/runtime.tsx:6 同样从 @umijs/max 导入 useModel
 * 信息时效: 截至 2026-07-30, @umijs/max 4.6.83
 */
type SetInitialStateUpdater = (
  prev: AppInitialState | undefined,
) => AppInitialState;
interface InitialStateModel {
  initialState: AppInitialState | undefined;
  setInitialState: (updater: SetInitialStateUpdater) => void;
  loading: boolean;
}
// @ts-ignore — Umi Max d.ts 未静态导出 useModel(见上方注释),运行时由 Umi 注入
import { useModel } from '@umijs/max';
// 2026-08-22：useAccess 同样未静态导出，用于按权限过滤"系统设置"入口
// @ts-ignore
import { useAccess } from '@umijs/max';

// ── 任务2.1：通知中心懒加载 ──
// NotificationCenter 含 antd Dropdown/Badge + WebSocket 订阅 + notification service，
// 用 React.lazy 拆分独立 chunk；fallback 为简化铃铛图标（避免 header 空洞）
const NotificationCenter = lazy(() => import('@/components/NotificationCenter'));

interface SearchOption {
  label: React.ReactNode;
  value: string;
  group: string;
  navigateTo: string;
}

const HeaderBar: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  // P1-08: 登出后同步 initialState,确保 access.ts 路由守卫识别用户已登出
  // 类型断言补充 useModel 返回值类型(见文件顶部 useModel 类型补丁注释)
  const { setInitialState } = useModel('@@initialState') as unknown as InitialStateModel;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const access = useAccess() as unknown as Record<string, boolean> | undefined;
  const [searchOptions, setSearchOptions] = useState<SearchOption[]>([]);
  const [searchValue, setSearchValue] = useState('');
  const debounceTimer = useRef<ReturnType<typeof setTimeout>>();

  const handleSearch = useCallback(
    (keyword: string) => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
      }

      if (!keyword.trim()) {
        setSearchOptions([]);
        return;
      }

      debounceTimer.current = setTimeout(async () => {
        try {
          const result = await globalSearch(keyword.trim());
          const data = result.data as SearchResult;
          const options: SearchOption[] = [];

          if (data.contents?.length) {
            data.contents.forEach((item) => {
              options.push({
                label: (
                  <Space>
                    <span>{item.title}</span>
                  </Space>
                ),
                value: `${item.id}`,
                group: '内容',
                navigateTo: `/content/${item.id}/detail`,
              });
            });
          }

          if (data.accounts?.length) {
            data.accounts.forEach((item) => {
              options.push({
                label: (
                  <Space>
                    <span>{item.name}</span>
                    <span style={{ color: 'var(--text-tertiary)', fontSize: 12 }}>{item.platform}</span>
                  </Space>
                ),
                value: item.id,
                group: '账号',
                navigateTo: `/matrix/accounts`,
              });
            });
          }

          if (data.collected?.length) {
            data.collected.forEach((item) => {
              options.push({
                label: (
                  <Space>
                    <span>{item.title}</span>
                    <span style={{ color: 'var(--text-tertiary)', fontSize: 12 }}>{item.platform}</span>
                  </Space>
                ),
                value: item.id,
                group: '采集数据',
                navigateTo: `/collection/results`,
              });
            });
          }

          setSearchOptions(options);
        } catch {
          setSearchOptions([]);
        }
      }, 300);
    },
    [],
  );

  const groupedOptions = useMemo(() => {
    const groups = [...new Set(searchOptions.map((opt) => opt.group))];
    return groups.map((group) => ({
      label: group,
      options: searchOptions
        .filter((opt) => opt.group === group)
        .map((opt) => ({ label: opt.label, value: opt.value })),
    }));
  }, [searchOptions]);

  const handleSelect = (value: string) => {
    const option = searchOptions.find((opt) => opt.value === value);
    if (option) {
      navigate(option.navigateTo);
      setSearchValue('');
      setSearchOptions([]);
    }
  };

  const handleLogout = async () => {
    // P2 修复：logout 现在是 async，需 await 后端清除 cookie 后再跳转
    await logout();
    // 2026-08-22：登出即断开实时通道（SPA 内跳转不刷新页面，
    // 不主动 disconnect 会残留已认证 socket 与通知监听）
    useWebSocketStore.getState().disconnect();
    // P1-08: 同步 initialState.currentUser 为 null,使 access.ts 路由守卫识别用户已登出
    await setInitialState((s) => ({ ...s, currentUser: null }));
    navigate('/login');
  };

  const dropdownItems = [
    {
      key: 'profile',
      icon: React.createElement(UserOutlined),
      label: '个人设置',
      onClick: () => navigate('/settings/profile'),
    },
    // 2026-08-22：系统设置为管理员入口（/settings/system 路由 access=canAdmin），
    // 无权限时按 access 过滤，与侧边栏菜单过滤口径一致
    ...(access?.canAdmin
      ? [
          {
            key: 'settings',
            icon: React.createElement(SettingOutlined),
            label: '系统设置',
            onClick: () => navigate('/settings/system'),
          },
        ]
      : []),
    { type: 'divider' as const, key: 'divider' },
    {
      key: 'logout',
      icon: React.createElement(LogoutOutlined),
      label: '退出登录',
      onClick: handleLogout,
    },
  ];

  return (
    <Space size="middle">
      <AutoComplete
        value={searchValue}
        options={groupedOptions}
        onSearch={(val) => {
          setSearchValue(val);
          handleSearch(val);
        }}
        onSelect={handleSelect}
        style={{ width: 'clamp(96px, calc(100vw - 230px), 260px)' }}
        notFoundContent="未找到相关结果"
      >
        <Input
          placeholder="全局搜索..."
          prefix={React.createElement(SearchOutlined)}
          allowClear
        />
      </AutoComplete>
      {/* 任务2.1：NotificationCenter 懒加载，fallback 为简化铃铛图标 */}
      <Suspense
        fallback={
          <Badge count={0} size="small" offset={[-2, 2]}>
            <button
              type="button"
              aria-label="通知中心加载中"
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                padding: 4,
                color: 'var(--color-text-secondary, #6B6A66)',
              }}
            >
              <BellOutlined style={{ fontSize: 18 }} />
            </button>
          </Badge>
        }
      >
        <NotificationCenter />
      </Suspense>
      <Dropdown menu={{ items: dropdownItems }} placement="bottomRight">
        <Space style={{ cursor: 'pointer' }}>
          <Avatar size="small" icon={React.createElement(UserOutlined)} src={user?.avatar} />
          <span className="layout-shell__username">{user?.username || '用户'}</span>
        </Space>
      </Dropdown>
    </Space>
  );
};

export default HeaderBar;
