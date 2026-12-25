import React from 'react';
import { Tag, Button, Space, Popconfirm } from 'antd';
import dayjs from 'dayjs';
import {
  EyeOutlined, EditOutlined, CopyOutlined, RocketOutlined, DeleteOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import TiltCard from '@/components/TiltCard';
import type { Content } from '@/types/content';
import { statusColors, statusLabels, typeLabels, platformLabels } from '../constants';

/** ISO 时间串 → 本地化短格式（2026-08-23：此前直接渲染原始 ISO 串） */
function formatDateTime(value: string | undefined): string {
  if (!value) return '';
  const d = dayjs(value);
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : value;
}

interface ContentCardProps {
  item: Content;
  index: number;
  isSelected: boolean;
  onToggleSelect: (id: string) => void;
  onDelete: (id: string, title: string) => void;
  onCopy: (item: Content) => void;
}

/**
 * 单个内容卡片。
 * 设计意图：
 * 1. 非对称构图：通过 index % 3 计算 offset 营造错落（规范 3.2）
 * 2. 选中态用 inset box-shadow 暗示边界（无边框设计 7.1）
 * 3. 内嵌操作按钮组：查看 / 编辑 / 复制 / 去发布 / 删除
 *
 * 从 list.tsx 抽离以减少主文件长度。
 */
const ContentCard: React.FC<ContentCardProps> = ({
  item,
  index,
  isSelected,
  onToggleSelect,
  onDelete,
  onCopy,
}) => {
  const navigate = useNavigate();
  // 非对称构图：每隔一个卡片添加 intentional offset（规范 3.2）
  const offset = index % 3 === 1 ? 16 : index % 3 === 2 ? -8 : 0;

  return (
    <TiltCard
      offset={offset}
      onClick={() => navigate(`/content/${item.id}/detail`)}
    >
      <div
        style={{
          padding: 16,
          position: 'relative',
          boxShadow: isSelected ? '0 0 0 2px var(--color-primary, #4A6FA5) inset' : undefined,
          borderRadius: isSelected ? 8 : undefined,
        }}
      >
        {/* 选中复选框（任务2 批量操作入口） */}
        <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 2 }}>
          <input
            type="checkbox"
            checked={isSelected}
            onChange={(e) => {
              e.stopPropagation();
              onToggleSelect(item.id);
            }}
            onClick={(e) => e.stopPropagation()}
            aria-label={`选择 ${item.title}`}
            style={{
              width: 16,
              height: 16,
              cursor: 'pointer',
              accentColor: 'var(--color-primary, #4A6FA5)',
            }}
          />
        </div>
        <div
          style={{
            fontSize: 15,
            fontWeight: 600,
            color: 'var(--text-color, #1A1A1E)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            marginBottom: 8,
            paddingRight: 24,
          }}
        >
          {item.title}
        </div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
          <Tag>{typeLabels[item.contentType] || item.contentType}</Tag>
          <Tag color={statusColors[item.status]}>{statusLabels[item.status]}</Tag>
          {item.platform && (
            <Tag>{platformLabels[item.platform] || item.platform}</Tag>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-tertiary, #8E8D89)', marginBottom: 12 }}>
          v{item.version} · {formatDateTime(item.updatedAt)}
        </div>
        {/* 2026-08-23 修复：操作行加 wrap——5 个按钮在 lg=6 列宽下必然超宽，
            不换行会横向溢出卡片，溢出的"删除"按钮被相邻卡片不透明背景遮盖 */}
        <Space wrap size={[4, 4]}>
          <Button
            type="link"
            size="small"
            icon={React.createElement(EyeOutlined)}
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/content/${item.id}/detail`);
            }}
          >
            查看
          </Button>
          <Button
            type="link"
            size="small"
            icon={React.createElement(EditOutlined)}
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/content/${item.id}/edit`);
            }}
          >
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            icon={React.createElement(CopyOutlined)}
            onClick={(e) => {
              e.stopPropagation();
              onCopy(item);
            }}
          >
            复制
          </Button>
          <Button
            type="link"
            size="small"
            icon={React.createElement(RocketOutlined)}
            onClick={(e) => {
              e.stopPropagation();
              // 流程衔接（任务1）：去发布，携带 contentId/contentTitle
              const params = new URLSearchParams({
                contentId: item.id,
                contentTitle: item.title,
              });
              navigate(`/matrix/publish?${params.toString()}`);
            }}
          >
            去发布
          </Button>
          <Popconfirm
            title="删除内容"
            description="删除后无法恢复，确定要删除吗？"
            onConfirm={(e) => {
              e?.stopPropagation();
              onDelete(item.id, item.title);
            }}
            onCancel={(e) => e?.stopPropagation()}
            okText="确认删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
          >
            <Button
              type="link"
              size="small"
              danger
              icon={React.createElement(DeleteOutlined)}
              onClick={(e) => e.stopPropagation()}
            >
              删除
            </Button>
          </Popconfirm>
        </Space>
      </div>
    </TiltCard>
  );
};

export default ContentCard;
