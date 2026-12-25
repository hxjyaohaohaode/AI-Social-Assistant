/**
 * 智能素材库详情页 — 顶部导航条。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层信息：返回按钮 + 素材类型徽标 + 主操作区（识别 / 编辑 / 删除）
 *   2. 玻璃质感容器：rgba(250,249,247,0.85) + backdrop-filter blur(16px)（第四章 4.2）
 *   3. 非对称构图：左侧返回与标题、右侧主操作群（第三章 3.2）
 *   4. Spring 微交互：按钮悬停浮起 -2px、按下下沉 1px（第六章 6.2 / 6.3）
 *   5. 无边框设计：仅靠留白与色彩差异定义边界（第七章 7.1）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Button, Space, Tag, Tooltip, Typography } from 'antd';
import Icon from '@/components/Icon';
import { type SmartAsset } from '@/services/smart-asset';
import { SOURCE_LABELS, TYPE_ICON } from '../constants';

const { Text } = Typography;

/** DetailHeader 组件 Props */
export interface DetailHeaderProps {
    /** 当前素材实体 */
    asset: SmartAsset;
    /** 是否正在触发 AI 识别 */
    recognizing: boolean;
    /** 触发 AI 识别回调 */
    onRecognize: () => void;
    /** 打开编辑元数据 Modal 回调 */
    onEdit: () => void;
    /** 软删除回调（已含二次确认） */
    onDelete: () => void;
    /** 返回列表回调 */
    onBack: () => void;
}

/** 顶部导航条组件 */
const DetailHeader: React.FC<DetailHeaderProps> = ({
    asset,
    recognizing,
    onRecognize,
    onEdit,
    onDelete,
    onBack,
}) => {
    const isVideo = asset.type === 'video';

    return (
        <div
            style={{
                marginBottom: 20,
                padding: '16px 20px',
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(16px)',
                borderRadius: 14,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                flexWrap: 'wrap',
            }}
        >
            {/* 左侧：返回按钮 + 类型徽标 + 标题 */}
            <Space size={12} align="center">
                <Button
                    type="text"
                    icon={React.createElement(Icon, { name: 'ArrowLeft' })}
                    onClick={onBack}
                    aria-label="返回素材列表"
                    style={{ borderRadius: 8 }}
                />
                <Tag
                    style={{
                        margin: 0,
                        padding: '2px 10px',
                        background: 'rgba(74, 111, 165, 0.08)',
                        border: 'none',
                        color: '#4A6FA5',
                        borderRadius: 6,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                    }}
                >
                    <Icon name={TYPE_ICON[asset.type]} size={14} />
                    {isVideo ? '视频' : '图片'}
                </Tag>
                <Text strong style={{ fontSize: 15 }}>
                    {SOURCE_LABELS[asset.source] || asset.source}
                </Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                    {asset.id.slice(0, 8)}
                </Text>
            </Space>

            {/* 右侧：主操作群（识别 / 编辑 / 删除） */}
            <Space size={8} wrap>
                <Tooltip title="使用多视觉模型自动识别 11 维标签">
                    <Button
                        type="primary"
                        loading={recognizing}
                        icon={React.createElement(Icon, { name: 'Sparkles' })}
                        onClick={onRecognize}
                        style={{ borderRadius: 8 }}
                    >
                        {recognizing ? '识别中' : 'AI 识别'}
                    </Button>
                </Tooltip>
                <Button
                    icon={React.createElement(Icon, { name: 'Edit' })}
                    onClick={onEdit}
                    style={{ borderRadius: 8 }}
                >
                    编辑元数据
                </Button>
                <Button
                    danger
                    icon={React.createElement(Icon, { name: 'Trash' })}
                    onClick={onDelete}
                    style={{ borderRadius: 8 }}
                >
                    删除
                </Button>
            </Space>
        </div>
    );
};

export default DetailHeader;
