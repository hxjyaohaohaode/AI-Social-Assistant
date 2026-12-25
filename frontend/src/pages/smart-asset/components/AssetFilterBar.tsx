/**
 * 智能素材库 — 顶部筛选栏。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层（第一章 1.3 / 第八章 8.1）：首屏可见，承载搜索/类型筛选/标签筛选/上传入口
 *   2. 亚克力质感（第四章 4.5）：底色 rgba(250,249,247,0.85) + backdrop-filter blur(16px)
 *   3. 无边框设计（第七章 7.1）：通过留白与背景色差异定义边界，仅 1px 透明边框
 *   4. 浅色配色（第二章 2.1）：暖米白基底，禁纯白
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { Button, Col, Input, Row, Segmented, Space, Tag, Typography } from 'antd';
import Icon from '@/components/Icon';
import type { SmartAssetType } from '@/services/smart-asset';
import { TYPE_OPTIONS } from '../constants';

const { Text } = Typography;

/** AssetFilterBar 组件 Props */
export interface AssetFilterBarProps {
    /** 关键词/标签输入值 */
    keyword: string;
    /** 关键词变更回调 */
    onKeywordChange: (val: string) => void;
    /** 按下回车 / 添加标签 */
    onAddTag: () => void;
    /** 当前激活的标签筛选列表 */
    activeTags: string[];
    /** 移除标签筛选 */
    onRemoveTag: (tag: string) => void;
    /** 当前激活的类型筛选 */
    activeType: 'all' | SmartAssetType;
    /** 切换类型筛选 */
    onTypeChange: (val: 'all' | SmartAssetType) => void;
    /** 点击上传素材 */
    onUploadClick: () => void;
}

/** 顶部筛选栏组件 */
const AssetFilterBar: React.FC<AssetFilterBarProps> = ({
    keyword,
    onKeywordChange,
    onAddTag,
    activeTags,
    onRemoveTag,
    activeType,
    onTypeChange,
    onUploadClick,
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
            <Row gutter={[16, 16]} align="middle" justify="space-between">
                <Col xs={24} md={10}>
                    <Input
                        placeholder="按标签搜索：人物名、场景、动作..."
                        prefix={React.createElement(Icon, { name: 'Search', color: '#8E8D89' })}
                        value={keyword}
                        onChange={(e) => onKeywordChange(e.target.value)}
                        onPressEnter={onAddTag}
                        allowClear
                        size="large"
                        style={{
                            background: 'rgba(247, 248, 250, 0.6)',
                            border: 'none',
                            borderRadius: 10,
                            boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                        }}
                    />
                </Col>
                <Col xs={24} md={8}>
                    <Segmented
                        value={activeType}
                        onChange={(val) => onTypeChange(val as 'all' | SmartAssetType)}
                        options={TYPE_OPTIONS}
                        block
                        size="large"
                    />
                </Col>
                <Col xs={24} md={6} style={{ textAlign: 'right' }}>
                    <Button
                        type="primary"
                        size="large"
                        icon={React.createElement(Icon, { name: 'Upload' })}
                        onClick={onUploadClick}
                        style={{ borderRadius: 10 }}
                    >
                        上传素材
                    </Button>
                </Col>
            </Row>

            {/* 标签筛选区 */}
            {activeTags.length > 0 && (
                <div style={{ marginTop: 12 }}>
                    <Space size={6} wrap>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            当前标签：
                        </Text>
                        {activeTags.map((tag) => (
                            <Tag
                                key={tag}
                                closable
                                onClose={() => onRemoveTag(tag)}
                                style={{
                                    background: 'rgba(74, 111, 165, 0.08)',
                                    border: 'none',
                                    color: '#4A6FA5',
                                    borderRadius: 4,
                                }}
                            >
                                {tag}
                            </Tag>
                        ))}
                    </Space>
                </div>
            )}
        </div>
    );
};

export default AssetFilterBar;
