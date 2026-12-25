/**
 * 智能素材库标签管理页 — 顶部标题与维度筛选栏。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层信息：标题 + 11 维 Segmented + 批量打标签入口
 *   2. 玻璃质感容器（第四章 4.2）
 *   3. 错落布局：标题与操作分置两端（第三章 3.2 非对称构图）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Button, Segmented, Space, Typography } from 'antd';
import Icon from '@/components/Icon';
import type { AssetTagType } from '@/services/smart-asset';
import { TAG_DIMENSION_OPTIONS } from '../constants';

const { Title, Paragraph } = Typography;

/** TagsHeader 组件 Props */
export interface TagsHeaderProps {
    /** 当前激活的维度（'all' 或具体维度） */
    activeType: 'all' | AssetTagType;
    /** 维度变更回调 */
    onActiveTypeChange: (t: 'all' | AssetTagType) => void;
    /** 点击「批量打标签」回调 */
    onBatchClick: () => void;
}

/** 顶部标题与维度筛选栏组件 */
const TagsHeader: React.FC<TagsHeaderProps> = ({
    activeType,
    onActiveTypeChange,
    onBatchClick,
}) => {
    return (
        <div
            style={{
                marginBottom: 24,
                padding: '20px 24px',
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(16px)',
                borderRadius: 16,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
            }}
        >
            <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
                <div>
                    <Title level={4} style={{ margin: 0 }}>
                        <Icon name="Tag" /> 标签管理
                    </Title>
                    <Paragraph type="secondary" style={{ margin: '4px 0 0', fontSize: 12 }}>
                        11 维标签体系：人物 / 场景 / 动作 / 道具 / 情绪 / 品牌 / 时间 / 光线 / 构图 / 风格 / 自定义
                    </Paragraph>
                </div>
                <Space wrap>
                    <Segmented
                        value={activeType}
                        onChange={(val) => onActiveTypeChange(val as 'all' | AssetTagType)}
                        options={TAG_DIMENSION_OPTIONS}
                    />
                    <Button
                        type="primary"
                        icon={React.createElement(Icon, { name: 'Plus' })}
                        onClick={onBatchClick}
                    >
                        批量打标签
                    </Button>
                </Space>
            </Space>
        </div>
    );
};

export default TagsHeader;
