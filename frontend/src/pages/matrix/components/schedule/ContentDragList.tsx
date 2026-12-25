import React, { useMemo } from 'react';
import { Empty, Space, Tag, Typography } from 'antd';
import Icon from '@/components/Icon';
import type { Content } from '@/types/content';
import { PLATFORM_LABEL, CONTENT_TYPE_LABEL } from './constants';

const { Text } = Typography;

interface ContentDragListProps {
    contents: Content[];
    selectedContentId: string | null;
    onSelectContent: (id: string) => void;
    onDragStart: (e: React.DragEvent<HTMLDivElement>, contentId: string) => void;
}

/**
 * 手动调度左栏：未排期内容列表（可拖拽）。
 * 设计意图：玻璃质感容器 + Spring 悬停浮起 + 选中态高亮（规范 4.2 / 6.3）。
 * 从 ManualMode.tsx 抽离以减少主文件长度。
 */
const ContentDragList: React.FC<ContentDragListProps> = ({
    contents,
    selectedContentId,
    onSelectContent,
    onDragStart,
}) => {
    const count = useMemo(() => contents.length, [contents]);

    return (
        <div
            style={{
                background: 'rgba(255, 255, 255, 0.5)',
                borderRadius: 10,
                border: '1px solid rgba(209, 208, 204, 0.2)',
                padding: 8,
                maxHeight: 480,
                overflow: 'auto',
            }}
        >
            <Space style={{ marginBottom: 8, padding: '0 4px' }}>
                <Icon name="List" size={14} color="#4A6FA5" />
                <Text strong style={{ fontSize: 13 }}>未排期内容</Text>
                <Tag style={{ background: 'rgba(74, 111, 165, 0.08)', border: 'none', color: '#4A6FA5' }}>
                    {count}
                </Tag>
            </Space>
            {contents.length === 0 ? (
                <Empty
                    description="暂无内容"
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    style={{ padding: 24 }}
                />
            ) : (
                <Space direction="vertical" size={6} style={{ width: '100%' }}>
                    {contents.map((c) => {
                        const isSelected = c.id === selectedContentId;
                        return (
                            <div
                                key={c.id}
                                draggable
                                onDragStart={(e) => onDragStart(e, c.id)}
                                onClick={() => onSelectContent(c.id)}
                                style={{
                                    padding: '8px 10px',
                                    borderRadius: 8,
                                    cursor: 'grab',
                                    background: isSelected
                                        ? 'rgba(74, 111, 165, 0.08)'
                                        : 'rgba(255, 255, 255, 0.6)',
                                    border: isSelected
                                        ? '1px solid rgba(74, 111, 165, 0.4)'
                                        : '1px solid rgba(209, 208, 204, 0.2)',
                                    transition: 'all 0.2s var(--spring-medium)',
                                }}
                                onMouseEnter={(e) => {
                                    if (!isSelected) {
                                        e.currentTarget.style.transform = 'translateY(-1px)';
                                        e.currentTarget.style.boxShadow = '0 2px 6px rgba(26, 26, 30, 0.06)';
                                    }
                                }}
                                onMouseLeave={(e) => {
                                    if (!isSelected) {
                                        e.currentTarget.style.transform = 'translateY(0)';
                                        e.currentTarget.style.boxShadow = 'none';
                                    }
                                }}
                            >
                                <Text
                                    ellipsis
                                    style={{ fontSize: 12, display: 'block', color: '#1A1A1E' }}
                                >
                                    {c.title}
                                </Text>
                                <Space size={4} style={{ marginTop: 2 }}>
                                    <Tag
                                        style={{
                                            margin: 0,
                                            fontSize: 10,
                                            background: 'rgba(142, 141, 137, 0.1)',
                                            border: 'none',
                                            color: '#8E8D89',
                                            padding: '0 4px',
                                        }}
                                    >
                                        {CONTENT_TYPE_LABEL[c.contentType] || c.contentType}
                                    </Tag>
                                    {c.platform && (
                                        <Tag
                                            style={{
                                                margin: 0,
                                                fontSize: 10,
                                                background: 'rgba(74, 111, 165, 0.1)',
                                                border: 'none',
                                                color: '#4A6FA5',
                                                padding: '0 4px',
                                            }}
                                        >
                                            {PLATFORM_LABEL[c.platform] || c.platform}
                                        </Tag>
                                    )}
                                </Space>
                            </div>
                        );
                    })}
                </Space>
            )}
        </div>
    );
};

export default ContentDragList;
