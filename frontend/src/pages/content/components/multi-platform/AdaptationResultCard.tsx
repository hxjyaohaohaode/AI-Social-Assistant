/**
 * 单平台适配结果卡片（任务3.3）
 *
 * 展示 AI 适配后的单平台内容：
 *   - 平台标识 + 尺寸建议
 *   - 适配后的标题（带 emoji / 话题标签）
 *   - 适配后的正文（按平台字数限制）
 *   - 推荐话题标签
 *   - 封面建议
 *   - 操作按钮：重新生成 / 编辑 / 保存到内容中心 / 直接发布
 *
 * 设计规范：
 *   - 浅色基底 + 无边框（规范 2.1 + 7.1）
 *   - Spring 入场（依次展开）
 *   - 平台色彩点缀（柔和色，规范 2.5）
 */
import React from 'react';
import { Button, Tag, Space, Tooltip } from 'antd';
import Icon from '@/components/Icon';
import type { PlatformAdaptation } from '@/services/content';
import { PLATFORM_META_MAP } from './constants';
import './index.less';

interface AdaptationResultCardProps {
    adaptation: PlatformAdaptation;
    /** 入场动画延迟（ms） */
    animationDelay?: number;
    /** 重新生成回调 */
    onRegenerate?: (platform: PlatformAdaptation['platform']) => void;
    /** 保存到内容中心回调 */
    onSave?: (adaptation: PlatformAdaptation) => void;
    /** 直接发布回调 */
    onPublish?: (adaptation: PlatformAdaptation) => void;
}

const AdaptationResultCard: React.FC<AdaptationResultCardProps> = ({
    adaptation,
    animationDelay = 0,
    onRegenerate,
    onSave,
    onPublish,
}) => {
    const meta = PLATFORM_META_MAP[adaptation.platform];

    return (
        <div
            className="adaptation-card"
            style={{ animationDelay: `${animationDelay}ms` }}
        >
            {/* 卡片头：平台标识 + 尺寸建议 */}
            <div className="adaptation-card__header">
                <div className="adaptation-card__platform">
                    <span
                        className="adaptation-card__platform-dot"
                        style={{ background: meta.color }}
                        aria-hidden="true"
                    />
                    <span className="adaptation-card__platform-name">{meta.label}</span>
                    <Tag className="adaptation-card__size-tag">{meta.size}</Tag>
                </div>
                <Tooltip title={meta.coverTip}>
                    <span className="adaptation-card__cover-tip" aria-label="封面建议">
                        <Icon name="Image" size={14} />
                        <span>{meta.coverTip}</span>
                    </span>
                </Tooltip>
            </div>

            {/* 适配后的标题 */}
            <div className="adaptation-card__section">
                <div className="adaptation-card__section-label">
                    <Icon name="Pencil" size={12} />
                    <span>标题</span>
                    <span className="adaptation-card__char-count">
                        {adaptation.title.length}/{meta.titleLimit}
                    </span>
                </div>
                <div className="adaptation-card__title">{adaptation.title}</div>
            </div>

            {/* 适配后的正文 */}
            <div className="adaptation-card__section">
                <div className="adaptation-card__section-label">
                    <Icon name="FileText" size={12} />
                    <span>正文</span>
                    <span className="adaptation-card__char-count">
                        {adaptation.body.length}/{meta.bodyLimit}
                    </span>
                </div>
                <div className="adaptation-card__body">{adaptation.body}</div>
            </div>

            {/* 推荐话题标签 */}
            <div className="adaptation-card__section">
                <div className="adaptation-card__section-label">
                    <Icon name="Tag" size={12} />
                    <span>推荐话题</span>
                </div>
                <div className="adaptation-card__tags">
                    {adaptation.tags.map((tag) => (
                        <Tag key={tag} className="adaptation-card__tag">
                            {tag.startsWith('#') ? tag : `#${tag}`}
                        </Tag>
                    ))}
                </div>
            </div>

            {/* 封面建议 */}
            <div className="adaptation-card__section">
                <div className="adaptation-card__section-label">
                    <Icon name="Image" size={12} />
                    <span>封面建议</span>
                </div>
                <div className="adaptation-card__cover">{adaptation.cover}</div>
            </div>

            {/* 操作按钮 */}
            <div className="adaptation-card__footer">
                <Space size={8} wrap>
                    <Button
                        size="small"
                        icon={<Icon name="Refresh" size={12} />}
                        onClick={() => onRegenerate?.(adaptation.platform)}
                    >
                        重新生成
                    </Button>
                    <Tooltip title="编辑功能开发中，请使用保存后到内容中心编辑">
                        <Button size="small" icon={<Icon name="Edit" size={12} />} disabled>
                            编辑
                        </Button>
                    </Tooltip>
                    <Button
                        size="small"
                        type="primary"
                        ghost
                        icon={<Icon name="Save" size={12} />}
                        onClick={() => onSave?.(adaptation)}
                    >
                        保存
                    </Button>
                    <Button
                        size="small"
                        type="primary"
                        icon={<Icon name="Upload" size={12} />}
                        onClick={() => onPublish?.(adaptation)}
                    >
                        发布
                    </Button>
                </Space>
            </div>
        </div>
    );
};

export default AdaptationResultCard;
