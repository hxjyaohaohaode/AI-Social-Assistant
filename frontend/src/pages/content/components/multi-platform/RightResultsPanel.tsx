/**
 * RightResultsPanel —— 多平台 AI 适配页右侧结果面板
 *
 * 设计意图：
 *   - 非对称构图右栏（46%），承载 AI 生成的多平台版本
 *   - 四态切换：loading / empty（未选内容）/ ready（已选内容未生成）/ results
 *   - AdaptationResultCard 错峰入场（80ms 间隔，规范 6.4）
 *   - 浅色基底 + 无边框 + Spring 动效（规范 2.1 + 7.1 + 6.2）
 *   - Lucide SVG 图标（规范 5.2）
 *
 * 样式依赖：父组件 multi-platform-adapt.tsx 已 import './multi-platform-adapt.less'，
 *   故 .mpa-right 系列类名全局可用，此处不再重复 import。
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { Spin, Empty } from 'antd';
import Icon from '@/components/Icon';
import type { AdaptPlatform, PlatformAdaptation } from '@/services/content';
import AdaptationResultCard from './AdaptationResultCard';

export interface RightResultsPanelProps {
    /** 是否正在调用 AI 适配 */
    adapting: boolean;
    /** 已生成的适配结果列表 */
    adaptations: PlatformAdaptation[];
    /** 是否已选择原始内容（contentId 是否有效） */
    hasContent: boolean;
    /** 重新生成单平台版本回调 */
    onRegenerate: (platform: AdaptPlatform) => void;
    /** 保存到内容中心回调 */
    onSave: (adaptation: PlatformAdaptation) => void;
    /** 直接发布回调 */
    onPublish: (adaptation: PlatformAdaptation) => void;
}

/** 错峰入场延迟基数（规范 6.4：相邻元素 30-80ms 间隔） */
const STAGGER_STEP_MS = 80;

const RightResultsPanel: React.FC<RightResultsPanelProps> = ({
    adapting,
    adaptations,
    hasContent,
    onRegenerate,
    onSave,
    onPublish,
}) => {
    /** 渲染主体内容：四态优先级 loading > results > ready > empty */
    const renderBody = (): React.ReactNode => {
        if (adapting) {
            return (
                <div className="mpa-right__loading">
                    <Spin tip="AI 正在生成多平台版本..." />
                </div>
            );
        }

        if (adaptations.length > 0) {
            return (
                <div className="mpa-right__list">
                    {adaptations.map((item, index) => (
                        <AdaptationResultCard
                            key={`${item.platform}-${index}`}
                            adaptation={item}
                            animationDelay={index * STAGGER_STEP_MS}
                            onRegenerate={onRegenerate}
                            onSave={onSave}
                            onPublish={onPublish}
                        />
                    ))}
                </div>
            );
        }

        // ready 态：已选内容但未生成结果
        if (hasContent) {
            return (
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                        <span style={{ color: '#8E8D89', fontSize: 13 }}>
                            内容已就绪，点击中部「开始 AI 适配」生成多平台版本
                        </span>
                    }
                />
            );
        }

        // empty 态：未选内容
        return (
            <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                    <span style={{ color: '#8E8D89', fontSize: 13 }}>
                        请先在左侧选择要适配的原始内容
                    </span>
                }
            />
        );
    };

    return (
        <section className="mpa-right">
            <div className="mpa-right__header">
                <Icon name="Sparkles" size={16} />
                <span>AI 生成结果</span>
                {adaptations.length > 0 && (
                    <span className="mpa-right__count">
                        {adaptations.length} 个平台版本
                    </span>
                )}
            </div>
            <div className="mpa-right__body">{renderBody()}</div>
        </section>
    );
};

export default RightResultsPanel;
