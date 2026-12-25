import React from 'react';
import { Row, Col } from 'antd';
import type { PlatformAccount } from '@/types/account';
import AccountCard from './AccountCard';
import SkeletonCard from '@/components/SkeletonCard';
import EmptyState from '@/components/EmptyState';
import { PlusOutlined } from '@ant-design/icons';
import { Button } from 'antd';

interface AccountGridProps {
  loading: boolean;
  data: PlatformAccount[];
  selectedIds: string[];
  platformFilter?: string;
  debouncedKeyword: string;
  onToggleSelect: (id: string) => void;
  onHealthCheck: (accountId: string) => void;
  onSync: (accountId: string) => void;
  onEdit: (account: PlatformAccount) => void;
  onCookieUpdate: (account: PlatformAccount) => void;
  onDelete: (account: PlatformAccount) => void;
  onBindCookie: (account: PlatformAccount) => void;
  onBindOAuth: (account: PlatformAccount) => void;
  onUnbind: (account: PlatformAccount) => void;
  onRefresh: () => void;
  onBind: () => void;
}

/**
 * 账号网格区域。
 * 设计意图：
 * 1. 加载态用 SkeletonCard 占位
 * 2. 空态用 EmptyState 引导（区分无数据 / 无匹配结果）
 * 3. 选中态用 inset box-shadow 暗示边界（无边框设计 7.1）
 * 4. 选中复选框右上角悬浮（玻璃质感，规范 4.2）
 *
 * 从 accounts.tsx 抽离以减少主文件长度。
 */
const AccountGrid: React.FC<AccountGridProps> = ({
  loading,
  data,
  selectedIds,
  platformFilter,
  debouncedKeyword,
  onToggleSelect,
  onHealthCheck,
  onSync,
  onEdit,
  onCookieUpdate,
  onDelete,
  onBindCookie,
  onBindOAuth,
  onUnbind,
  onRefresh,
  onBind,
}) => {
  if (loading) {
    return (
      <Row gutter={[16, 16]}>
        <div style={{ width: '100%', padding: '0 8px' }}>
          <SkeletonCard type="card" count={4} />
        </div>
      </Row>
    );
  }

  if (data.length === 0) {
    return (
      <Row gutter={[16, 16]}>
        <div style={{ width: '100%' }}>
          <EmptyState
            preset={platformFilter || debouncedKeyword ? 'no-result' : 'no-data'}
            type="asset"
            title={platformFilter || debouncedKeyword ? '未找到匹配的账号' : '暂无账号数据'}
            description={platformFilter || debouncedKeyword
              ? '当前筛选条件下没有匹配的账号，可调整筛选条件后重试'
              : '尚未绑定任何账号，绑定抖音/小红书账号开始使用矩阵功能'}
            retryText="刷新"
            onRetry={onRefresh}
          >
            <Button type="primary" icon={React.createElement(PlusOutlined)} onClick={onBind}>
              绑定账号
            </Button>
          </EmptyState>
        </div>
      </Row>
    );
  }

  return (
    <Row gutter={[16, 16]}>
      {data.map((account) => {
        const isSelected = selectedIds.includes(account.id);
        return (
          <Col xs={24} sm={12} lg={8} xl={6} key={account.id}>
            <div
              style={{
                position: 'relative',
                boxShadow: isSelected
                  ? '0 0 0 2px var(--color-primary, #4A6FA5) inset, 0 2px 8px rgba(26, 26, 30, 0.06)'
                  : undefined,
                borderRadius: 12,
                transition: 'box-shadow 0.25s var(--spring-medium, cubic-bezier(0.34, 1.56, 0.64, 1))',
              }}
            >
              {/* 任务2：选中复选框（右上角悬浮，玻璃质感） */}
              <div
                style={{
                  position: 'absolute',
                  top: 8,
                  right: 8,
                  zIndex: 5,
                  background: 'rgba(255, 255, 255, 0.7)',
                  backdropFilter: 'blur(8px)',
                  borderRadius: 6,
                  padding: 2,
                  cursor: 'pointer',
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect(account.id);
                }}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => onToggleSelect(account.id)}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`选择账号 ${account.displayName || account.id}`}
                  style={{
                    width: 16,
                    height: 16,
                    cursor: 'pointer',
                    accentColor: 'var(--color-primary, #4A6FA5)',
                  }}
                />
              </div>
              <AccountCard
                account={account}
                onHealthCheck={onHealthCheck}
                onSync={onSync}
                onEdit={onEdit}
                onCookieUpdate={onCookieUpdate}
                onDelete={onDelete}
                onBindCookie={onBindCookie}
                onBindOAuth={onBindOAuth}
                onUnbind={onUnbind}
              />
            </div>
          </Col>
        );
      })}
    </Row>
  );
};

export default AccountGrid;
