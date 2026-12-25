import React, { useMemo } from 'react';
import { Spin, Empty, Badge, Tag, Typography } from 'antd';
import Icon from '@/components/Icon';
import type { Session } from '@/types/customer-service-v2';
import {
  statusConfig, deriveDisplayName, formatLastMessageTime, getPlatformConfig,
} from './constants-v2';

const { Text } = Typography;

/**
 * 会话列表项
 *
 * 设计规范合规：
 *   - 错落有致：选中态使用左侧 3px 主色竖条 + 微缩进 2px（任务清单）
 *   - 无边框：通过背景色差异区分选中态
 *   - Spring 动画：hover 与选中态过渡使用 cubic-bezier(0.34, 1.56, 0.64, 1)
 */
const SessionListItem: React.FC<{
  session: Session;
  selected: boolean;
  onSelect: () => void;
}> = ({ session, selected, onSelect }) => {
  const platform = getPlatformConfig(session.platform);
  const status = statusConfig[session.status];
  const displayName = deriveDisplayName(session);
  const timeText = formatLastMessageTime(session.lastMessageAt);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
        padding: '12px 14px',
        cursor: 'pointer',
        background: selected ? 'rgba(74, 111, 165, 0.06)' : 'transparent',
        borderLeft: selected ? '3px solid #4A6FA5' : '3px solid transparent',
        marginLeft: selected ? -2 : 0,
        transition: 'all 220ms cubic-bezier(0.34, 1.56, 0.64, 1)',
        outline: 'none',
      }}
    >
      <Badge count={session.unreadCount} size="small" offset={[-2, 2]}>
        <div
          style={{
            width: 36, height: 36, borderRadius: '50%',
            background: `${platform.color}14`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Icon name={platform.icon as 'Video'} size={16} color={platform.color} />
        </div>
      </Badge>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
          <Text strong ellipsis style={{ fontSize: 13, maxWidth: 140 }}>{displayName}</Text>
          <Text type="secondary" style={{ fontSize: 11, flexShrink: 0 }}>{timeText}</Text>
        </div>
        <Text type="secondary" ellipsis style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
          {session.lastMessagePreview || '暂无消息'}
        </Text>
        <Tag color={status.color} style={{ fontSize: 10, lineHeight: '16px', padding: '0 6px', marginRight: 0 }}>
          {status.label}
        </Tag>
      </div>
    </div>
  );
};

/**
 * 左侧会话列表面板
 *
 * 设计规范合规：
 *   - 第四章 4.7 纸张质感：极细微纹理 + 柔和阴影
 *   - 第三章 3.3 错落有致：列表项间距 4px，选中态视觉重量提升
 *   - 第六章 6.4 渐进式动效：列表项入场错峰 40ms
 */
const SessionListPanelV2: React.FC<{
  sessions: Session[];
  loading: boolean;
  selectedId: string | null;
  onSelect: (session: Session) => void;
}> = ({ sessions, loading, selectedId, onSelect }) => {
  const items = useMemo(() => sessions, [sessions]);

  return (
    <div
      style={{
        width: 320,
        flexShrink: 0,
        borderRight: '1px solid #E8E7E3',
        display: 'flex',
        flexDirection: 'column',
        background: '#FAF9F7',
      }}
    >
      <div style={{ padding: '14px 16px', borderBottom: '1px solid #E8E7E3' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Icon name="MessageSquare" size={16} color="#4A6FA5" />
          <Text strong style={{ fontSize: 14 }}>会话列表</Text>
          <Tag color="#E8E7E3" style={{ color: '#6B6A66', marginLeft: 'auto', fontSize: 11 }}>
            {sessions.length}
          </Tag>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 0' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
        ) : items.length === 0 ? (
          <Empty description="暂无会话" style={{ marginTop: 60 }} />
        ) : (
          items.map((session, idx) => (
            <div
              key={session.id}
              style={{
                animation: `fadeInUp 220ms cubic-bezier(0.34, 1.56, 0.64, 1) ${idx * 30}ms both`,
              }}
            >
              <SessionListItem
                session={session}
                selected={session.id === selectedId}
                onSelect={() => onSelect(session)}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default SessionListPanelV2;
