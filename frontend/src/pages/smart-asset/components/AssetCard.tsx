/**
 * 智能素材库 — 单张素材卡片。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. Bento Grid 错落布局：依据索引 % 3 微调缩略图高度，避免千卡一面（第三章 3.3）
 *   2. 玻璃质感：卡片底色 rgba(245,243,239,0.72) + backdrop-filter blur(12px)（第四章 4.2）
 *   3. Spring 物理动画：transform/box-shadow 过渡，悬停浮起 -4px（第六章 6.1/6.2）
 *   4. 无边框设计：仅靠留白与色彩差异定义边界（第七章 7.1）
 *   5. 任务2：左上角选中 checkbox（半透明玻璃质感），右上角悬浮操作 Dropdown
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useMemo, useState } from 'react';
import { Button, Col, Dropdown, Image, Space, Tag, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import Icon from '@/components/Icon';
import { buildAssetUrl, type SmartAsset } from '@/services/smart-asset';
import dayjs from 'dayjs';
import { CARD_BASE_HEIGHT, CARD_HEIGHT_STEP, SOURCE_LABELS, TYPE_ICON } from '../constants';

const { Text, Paragraph } = Typography;

/** AssetCard 组件 Props */
export interface AssetCardProps {
    /** 素材实体 */
    asset: SmartAsset;
    /** 在列表中的索引，用于错落高度计算 */
    index: number;
    /** 是否处于选中态 */
    isSelected: boolean;
    /** 切换选中态 */
    onToggleSelect: (id: string) => void;
    /** 软删除素材（二次确认） */
    onDelete: (asset: SmartAsset) => void;
}

/** 单张素材卡片组件 */
const AssetCard: React.FC<AssetCardProps> = ({ asset, index, isSelected, onToggleSelect, onDelete }) => {
    const navigate = useNavigate();
    /** 卡片悬停态：控制悬浮操作按钮的显隐（修复原逻辑只在按钮自身 hover 时显示的 bug） */
    const [isHovered, setIsHovered] = useState(false);

    const thumbUrl = useMemo(
        () => buildAssetUrl(asset.thumbnailPath) || buildAssetUrl(asset.filePath),
        [asset.thumbnailPath, asset.filePath],
    );
    const isVideo = asset.type === 'video';
    const cardHeight = CARD_BASE_HEIGHT + (index % 3) * CARD_HEIGHT_STEP;

    /** 卡片悬浮菜单项 */
    const cardActions = useMemo(() => [
        { key: 'detail', label: '查看详情', icon: React.createElement(Icon, { name: 'Eye' }) },
        { key: 'recognize', label: '触发 AI 识别', icon: React.createElement(Icon, { name: 'Sparkles' }) },
        { type: 'divider' as const },
        {
            key: 'delete', label: '移入回收站',
            icon: React.createElement(Icon, { name: 'Trash', color: '#C73E3E' }),
            danger: true,
        },
    ], []);

    /** 悬浮菜单点击 */
    const handleActionClick = (key: string) => {
        if (key === 'detail') {
            navigate(`/smart-assets/${asset.id}`);
        } else if (key === 'recognize') {
            navigate(`/smart-assets/${asset.id}?action=recognize`);
        } else if (key === 'delete') {
            onDelete(asset);
        }
    };

    const selectedShadow = '0 0 0 2px var(--color-primary, #4A6FA5) inset, 0 1px 2px rgba(26, 26, 30, 0.04)';
    const defaultShadow = '0 1px 2px rgba(26, 26, 30, 0.04)';
    /** 渐进式入场动画：错峰延迟，最多 8 张后不再增加延迟（规范 6.4） */
    const enterDelay = Math.min(index, 8) * 40;

    return (
        <Col xs={24} sm={12} md={8} lg={6}>
            <div
                className="smart-asset-card"
                style={{
                    position: 'relative',
                    background: 'rgba(245, 243, 239, 0.72)',
                    backdropFilter: 'blur(12px)',
                    borderRadius: 16,
                    overflow: 'hidden',
                    transition: 'transform 0.35s var(--spring-medium), box-shadow 0.35s var(--spring-medium)',
                    cursor: 'pointer',
                    boxShadow: isSelected ? selectedShadow : defaultShadow,
                    animation: `pageEnter 0.4s ${enterDelay}ms var(--spring-medium) both`,
                }}
                onClick={() => navigate(`/smart-assets/${asset.id}`)}
                onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-4px)';
                    e.currentTarget.style.boxShadow = '0 10px 18px rgba(26, 26, 30, 0.08)';
                    setIsHovered(true);
                }}
                onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = isSelected ? selectedShadow : defaultShadow;
                    setIsHovered(false);
                }}
            >
                {/* 左上角选中复选框（半透明玻璃质感） */}
                <div
                    style={{
                        position: 'absolute', top: 12, left: 12, zIndex: 5,
                        background: 'rgba(255, 255, 255, 0.7)',
                        backdropFilter: 'blur(8px)',
                        borderRadius: 6, padding: 2, cursor: 'pointer',
                    }}
                    onClick={(e) => { e.stopPropagation(); onToggleSelect(asset.id); }}
                >
                    <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(asset.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`选择素材 ${asset.id}`}
                        style={{
                            width: 16, height: 16, cursor: 'pointer',
                            accentColor: 'var(--color-primary, #4A6FA5)',
                        }}
                    />
                </div>

                {/* 缩略图区域 */}
                <div
                    style={{
                        height: cardHeight,
                        background: 'linear-gradient(135deg, #F2F1ED 0%, #E8E7E3 100%)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        position: 'relative', overflow: 'hidden',
                    }}
                >
                    {thumbUrl ? (
                        <Image
                            src={thumbUrl}
                            alt={asset.id}
                            preview={false}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                    ) : (
                        <Icon name={TYPE_ICON[asset.type]} size={48} color="#B5B4B0" />
                    )}

                    {/* 类型角标（左上，半透明玻璃质感）— 右移避免与 checkbox 重叠 */}
                    <div
                        style={{
                            position: 'absolute', top: 12, left: 44,
                            padding: '4px 10px',
                            background: 'rgba(255, 255, 255, 0.7)',
                            backdropFilter: 'blur(8px)',
                            borderRadius: 12, fontSize: 12, color: '#1A1A1E',
                            display: 'flex', alignItems: 'center', gap: 4,
                        }}
                    >
                        <Icon name={TYPE_ICON[asset.type]} size={14} />
                        <span>{isVideo ? '视频' : '图片'}</span>
                    </div>

                    {/* 悬浮操作按钮（右上，卡片 hover 时显示，修复原逻辑 bug） */}
                    <div
                        style={{
                            position: 'absolute', top: 12, right: 12,
                            opacity: isHovered ? 1 : 0,
                            transition: 'opacity 0.2s var(--spring-medium)',
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <Dropdown
                            trigger={['click']}
                            menu={{ items: cardActions, onClick: ({ key }) => handleActionClick(key) }}
                        >
                            <Button
                                type="text"
                                size="small"
                                icon={React.createElement(Icon, { name: 'Ellipsis' })}
                                style={{
                                    background: 'rgba(255, 255, 255, 0.8)',
                                    backdropFilter: 'blur(8px)',
                                    borderRadius: 8,
                                }}
                            />
                        </Dropdown>
                    </div>
                </div>

                {/* 元数据区（无边框设计，仅靠留白与色彩差异） */}
                <div style={{ padding: '14px 16px 16px' }}>
                    <Space size={6} wrap style={{ marginBottom: 6 }}>
                        <Tag
                            style={{
                                margin: 0,
                                background: 'rgba(74, 111, 165, 0.08)',
                                border: 'none',
                                color: '#4A6FA5',
                                borderRadius: 4,
                            }}
                        >
                            {SOURCE_LABELS[asset.source] || asset.source}
                        </Tag>
                        {asset.fileHash && (
                            <Text type="secondary" style={{ fontSize: 11 }}>
                                {asset.fileHash.slice(0, 8)}
                            </Text>
                        )}
                    </Space>
                    <Paragraph
                        type="secondary"
                        style={{ margin: 0, fontSize: 12, color: 'var(--text-tertiary)' }}
                    >
                        {dayjs(asset.createdAt).format('YYYY-MM-DD HH:mm')}
                    </Paragraph>
                </div>
            </div>
        </Col>
    );
};

export default AssetCard;
