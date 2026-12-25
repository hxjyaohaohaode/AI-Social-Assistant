/**
 * 智能素材库回收站页 — 单个回收站项卡片。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. Bento Grid 错落布局 + 渐进式入场（第三章 3.3 / 第六章 6.4）
 *   2. 玻璃质感容器：rgba(245,243,239,0.72) + backdrop-filter blur(12px)（第四章 4.2）
 *   3. Spring 物理动画：悬停浮起 -2px + 阴影加深（第六章 6.2）
 *   4. 缩略图占位使用微渐变（第二章 2.4）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Button, Col, Image as AntImage, Popconfirm, Space, Tooltip, Typography } from 'antd';
import Icon from '@/components/Icon';
import {
    buildAssetUrl,
    type RecycleBinItem,
} from '@/services/smart-asset';
import { extractRecycleSnapshot, calcRemainingDays, getExpiryStatus } from '../utils';
import dayjs from 'dayjs';

const { Paragraph } = Typography;

/** RecycleItemCard 组件 Props */
export interface RecycleItemCardProps {
    /** 回收站项实体 */
    item: RecycleBinItem;
    /** 在列表中的索引，用于错峰动画 */
    index: number;
    /** 当前操作的加载态 key（如 'restore-<id>' / 'delete-<id>' / 'clear-all'） */
    actionLoading: string | null;
    /** 恢复素材回调 */
    onRestore: (item: RecycleBinItem) => void;
    /** 彻底删除回调（已包含二次确认） */
    onPermanentDelete: (item: RecycleBinItem) => void;
}

/** 单个回收站项卡片组件 */
const RecycleItemCard: React.FC<RecycleItemCardProps> = ({
    item,
    index,
    actionLoading,
    onRestore,
    onPermanentDelete,
}) => {
    const snap = extractRecycleSnapshot(item);
    const thumbUrl = buildAssetUrl(snap.thumbnailPath) || buildAssetUrl(snap.filePath);
    const remainDays = calcRemainingDays(item.expireAt);
    const expiry = getExpiryStatus(remainDays);

    return (
        <Col xs={24} sm={12} md={8} lg={6}>
            <div
                style={{
                    position: 'relative',
                    background: 'rgba(245, 243, 239, 0.72)',
                    backdropFilter: 'blur(12px)',
                    borderRadius: 14,
                    overflow: 'hidden',
                    transition: 'transform 0.35s var(--spring-medium), box-shadow 0.35s var(--spring-medium)',
                    boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                    animation: `pageEnter 0.4s ${index * 40}ms var(--spring-medium) both`,
                }}
                onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 8px 14px rgba(26, 26, 30, 0.08)';
                }}
                onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 1px 2px rgba(26, 26, 30, 0.04)';
                }}
            >
                {/* 缩略图区域 */}
                <div
                    style={{
                        height: 160,
                        background: 'linear-gradient(135deg, #F2F1ED 0%, #E8E7E3 100%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        position: 'relative',
                        overflow: 'hidden',
                    }}
                >
                    {thumbUrl ? (
                        <AntImage
                            src={thumbUrl}
                            alt={item.id}
                            preview={false}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                    ) : (
                        <Icon name={snap.type === 'image' ? 'Image' : 'Video'} size={40} color="#B5B4B0" />
                    )}
                    {/* 类型角标 */}
                    <div
                        style={{
                            position: 'absolute',
                            top: 10,
                            left: 10,
                            padding: '3px 10px',
                            background: 'rgba(255, 255, 255, 0.72)',
                            backdropFilter: 'blur(8px)',
                            borderRadius: 10,
                            fontSize: 12,
                            color: '#1A1A1E',
                        }}
                    >
                        {snap.type === 'image' ? '图片' : '视频'}
                    </div>
                    {/* 过期角标 */}
                    <Tooltip title={`删除于 ${dayjs(item.deletedAt).format('YYYY-MM-DD HH:mm')}`}>
                        <div
                            style={{
                                position: 'absolute',
                                top: 10,
                                right: 10,
                                padding: '3px 10px',
                                background: `${expiry.color}1F`,
                                backdropFilter: 'blur(8px)',
                                borderRadius: 10,
                                fontSize: 11,
                                color: expiry.color,
                                fontWeight: 500,
                            }}
                        >
                            {expiry.label}
                        </div>
                    </Tooltip>
                </div>
                {/* 元数据 + 操作 */}
                <div style={{ padding: '12px 14px 14px' }}>
                    <Paragraph type="secondary" style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>
                        删除于 {dayjs(item.deletedAt).format('YYYY-MM-DD HH:mm')}
                    </Paragraph>
                    <Space size={6} style={{ marginTop: 8 }} wrap>
                        <Button
                            size="small"
                            type="primary"
                            ghost
                            icon={React.createElement(Icon, { name: 'Refresh' })}
                            loading={actionLoading === `restore-${item.id}`}
                            onClick={() => onRestore(item)}
                        >
                            恢复
                        </Button>
                        <Popconfirm
                            title="彻底删除此素材？"
                            description="此操作不可撤销。"
                            okText="删除"
                            cancelText="取消"
                            okButtonProps={{ danger: true }}
                            onConfirm={() => onPermanentDelete(item)}
                        >
                            <Button
                                size="small"
                                danger
                                icon={React.createElement(Icon, { name: 'Trash' })}
                                loading={actionLoading === `delete-${item.id}`}
                            >
                                彻底删除
                            </Button>
                        </Popconfirm>
                    </Space>
                </div>
            </div>
        </Col>
    );
};

export default RecycleItemCard;
