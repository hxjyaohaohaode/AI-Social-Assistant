import React from 'react';
import { Card, Avatar, Typography, Tag, Space, Button, Tooltip, Badge, Popconfirm } from 'antd';
import { SyncOutlined, SettingOutlined, LinkOutlined, DisconnectOutlined, CloudSyncOutlined, ReloadOutlined, DeleteOutlined, KeyOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import type { PlatformAccount, AccountBindingType } from '@/types/account';
import AccountHealthBadge from './AccountHealthBadge';

const { Text } = Typography;

interface AccountCardProps {
  account: PlatformAccount;
  onHealthCheck?: (accountId: string) => void;
  onSync?: (accountId: string) => void;
  onEdit?: (account: PlatformAccount) => void;
  onCookieUpdate?: (account: PlatformAccount) => void;
  onDelete?: (account: PlatformAccount) => void;
  /** Task 18.1：绑定 Cookie 回调 */
  onBindCookie?: (account: PlatformAccount) => void;
  /** Task 18.1：发起 OAuth 授权回调 */
  onBindOAuth?: (account: PlatformAccount) => void;
  /** Task 18.1：解绑凭证回调（仅清除凭证，不删除账号） */
  onUnbind?: (account: PlatformAccount) => void;
}

const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

const platformColors: Record<string, string> = {
  douyin: 'var(--accent-douyin)',
  xiaohongshu: 'var(--accent-xiaohongshu)',
  wechat_channel: 'var(--accent-wechat)',
};

const statusLabels: Record<string, string> = {
  active: '正常',
  expired: '过期',
  disabled: '已禁用',
  banned: '封禁',
};

const statusColors: Record<string, string> = {
  active: 'green',
  expired: 'default',
  disabled: 'orange',
  banned: 'red',
};

/**
 * Task 18.1：绑定方式标签映射。
 * 优先使用后端返回的 bindingType 字段，缺失时根据凭证标志位推断。
 */
const bindingTypeLabels: Record<AccountBindingType, string> = {
  cookie: 'Cookie',
  oauth: 'OAuth',
  manual: '手动',
};

const bindingTypeColors: Record<AccountBindingType, string> = {
  cookie: 'blue',
  oauth: 'cyan',
  manual: 'default',
};

/**
 * Task 18.1：推断账号绑定方式。
 * 优先使用后端 bindingType 字段；若缺失，根据 hasAccessToken/hasCookieData 标志位推断。
 */
function inferBindingType(account: PlatformAccount): AccountBindingType {
  if (account.bindingType) return account.bindingType;
  if (account.hasAccessToken || account.hasRefreshToken) return 'oauth';
  if (account.hasCookieData) return 'cookie';
  return 'manual';
}

const isTokenValid = (account: PlatformAccount): boolean => {
  if (!account.tokenExpiresAt) return false;
  return new Date(account.tokenExpiresAt).getTime() > Date.now();
};

const isCookieBound = (account: PlatformAccount): boolean => {
  // P1 安全修复：后端返回 hasCookieData 布尔标志位，不再返回 cookieData 本体
  return !!account.hasCookieData;
};

const AccountCard: React.FC<AccountCardProps> = ({ account, onHealthCheck, onSync, onEdit, onCookieUpdate, onDelete, onBindCookie, onBindOAuth, onUnbind }) => {
  const tokenValid = isTokenValid(account);
  const cookieBound = isCookieBound(account);
  // P1 安全修复：使用 hasAccessToken/hasRefreshToken 标志位判断 OAuth 绑定状态
  const hasOAuth = !!(account.hasAccessToken || account.hasRefreshToken || cookieBound);
  const authorizationValid = cookieBound ? true : tokenValid;
  const isOAuthPlatform = account.platform === 'douyin';
  const showDataStats = isOAuthPlatform && hasOAuth && tokenValid;
  // Task 18.1：绑定方式（优先使用后端字段，缺失时本地推断）
  const bindingType = inferBindingType(account);
  const isBound = bindingType !== 'manual';

  return (
    <Card hoverable size="small" style={{ position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <Badge
          dot
          status={account.accountStatus === 'active' ? 'success' : account.accountStatus === 'disabled' ? 'warning' : 'error'}
          offset={[-4, 4]}
        >
          <Avatar size={48} src={account.avatarUrl} style={{ flexShrink: 0 }}>{account.displayName?.[0] || '?'}</Avatar>
        </Badge>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text strong ellipsis style={{ maxWidth: 100 }}>{account.displayName}</Text>
            <AccountHealthBadge score={account.healthScore} />
          </div>
          <Space size={4} wrap>
            <Tag color={statusColors[account.accountStatus]} style={{ fontSize: 11 }}>{statusLabels[account.accountStatus] || account.accountStatus}</Tag>
            <Tag color={platformColors[account.platform]} style={{ fontSize: 11 }}>{platformLabels[account.platform] || account.platform}</Tag>
            {/* Task 18.1：绑定方式标签 */}
            <Tag color={bindingTypeColors[bindingType]} style={{ fontSize: 11 }}>{bindingTypeLabels[bindingType]}</Tag>
          </Space>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-around', marginBottom: 12, fontSize: 12 }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontWeight: 600, color: 'var(--text-color)' }}>
            {showDataStats ? (account.followerCount ?? 0).toLocaleString() : account.followerCount ? account.followerCount.toLocaleString() : '--'}
          </div>
          <Text type="secondary" style={{ fontSize: 11 }}>粉丝</Text>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontWeight: 600, color: 'var(--text-color)' }}>
            {showDataStats ? (account.metadata?.totalFavorited ?? 0 as number).toLocaleString() : account.metadata?.totalFavorited ? (account.metadata.totalFavorited as number).toLocaleString() : '--'}
          </div>
          <Text type="secondary" style={{ fontSize: 11 }}>点赞</Text>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontWeight: 600, color: 'var(--text-color)' }}>
            {showDataStats ? (account.metadata?.awemeCount ?? 0 as number).toLocaleString() : account.metadata?.awemeCount ? (account.metadata.awemeCount as number).toLocaleString() : '--'}
          </div>
          <Text type="secondary" style={{ fontSize: 11 }}>内容</Text>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <Tooltip title={hasOAuth ? (authorizationValid ? '授权有效' : '授权已过期，请重新绑定') : '未授权绑定'}>
          <Tag
            icon={React.createElement(hasOAuth ? (authorizationValid ? LinkOutlined : DisconnectOutlined) : DisconnectOutlined)}
            color={hasOAuth && authorizationValid ? 'green' : hasOAuth ? 'orange' : 'default'}
            style={{ fontSize: 11 }}
          >
            {hasOAuth ? (authorizationValid ? '已授权' : '授权过期') : '未授权'}
          </Tag>
        </Tooltip>
        {account.lastSyncAt && (
          <Text type="secondary" style={{ fontSize: 10 }}>
            同步于 {new Date(account.lastSyncAt).toLocaleDateString()}
          </Text>
        )}
      </div>

      <Space size={4} wrap>
        <Button size="small" icon={React.createElement(CloudSyncOutlined)} onClick={() => onSync?.(account.id)}>
          同步数据
        </Button>
        <Button size="small" icon={React.createElement(SyncOutlined)} onClick={() => onHealthCheck?.(account.id)}>
          健康检查
        </Button>
        <Button size="small" icon={React.createElement(SettingOutlined)} onClick={() => onEdit?.(account)}>
          编辑
        </Button>
        {cookieBound && (
          <Button size="small" icon={React.createElement(ReloadOutlined)} onClick={() => onCookieUpdate?.(account)}>
            更新Cookie
          </Button>
        )}
        {/* Task 18.1：未绑定时显示绑定入口；已绑定时显示解绑凭证按钮 */}
        {!isBound && onBindCookie && (
          <Button size="small" icon={React.createElement(KeyOutlined)} onClick={() => onBindCookie(account)}>
            绑定Cookie
          </Button>
        )}
        {!isBound && onBindOAuth && isOAuthPlatform && (
          <Button size="small" icon={React.createElement(SafetyCertificateOutlined)} onClick={() => onBindOAuth(account)}>
            OAuth授权
          </Button>
        )}
        {isBound && onUnbind && (
          <Popconfirm
            title="解绑凭证"
            description="解绑后将清除该账号的授权凭证（Cookie/OAuth Token），账号基础信息保留。确定解绑凭证吗？"
            onConfirm={() => onUnbind(account)}
            okText="确认解绑"
            cancelText="取消"
            okButtonProps={{ danger: true }}
          >
            <Button size="small" danger icon={React.createElement(DisconnectOutlined)}>
              解绑凭证
            </Button>
          </Popconfirm>
        )}
        {onDelete && (
          <Popconfirm
            title="解绑账号"
            description="解绑后将清除该账号的所有授权信息和数据，此操作不可撤销。确定要解绑吗？"
            onConfirm={() => onDelete(account)}
            okText="确认解绑"
            cancelText="取消"
            okButtonProps={{ danger: true }}
          >
            <Button size="small" danger icon={React.createElement(DeleteOutlined)}>
              删除
            </Button>
          </Popconfirm>
        )}
      </Space>
    </Card>
  );
};

export default AccountCard;
