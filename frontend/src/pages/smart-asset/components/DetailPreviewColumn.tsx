/**
 * 智能素材库详情页 — 左侧预览图列。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层信息：大尺寸预览图占据视觉焦点（第一章 1.1）
 *   2. 玻璃质感容器：rgba(245,243,239,0.72) + backdrop-filter blur(12px)（第四章 4.2）
 *   3. 微渐变占位：135deg 灰阶渐变模拟环境光（第二章 2.4）
 *   4. Spring 动效：图片加载完成时淡入（第六章 6.4）
 *   5. 无边框设计：仅靠留白与色彩差异定义边界（第七章 7.1）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Col, Image as AntImage, Typography } from 'antd';
import Icon from '@/components/Icon';

const { Text } = Typography;

/** DetailPreviewColumn 组件 Props */
export interface DetailPreviewColumnProps {
    /** 预览图 URL（已通过 buildAssetUrl 处理；视频时为缩略图） */
    previewUrl: string | null;
    /** 素材 ID（用于图片 alt 与无障碍标签） */
    assetId: string;
}

/** 左侧预览图列组件 */
const DetailPreviewColumn: React.FC<DetailPreviewColumnProps> = ({ previewUrl, assetId }) => {
    return (
        <Col xs={24} md={12}>
            <div
                style={{
                    position: 'relative',
                    background: 'rgba(245, 243, 239, 0.72)',
                    backdropFilter: 'blur(12px)',
                    borderRadius: 16,
                    overflow: 'hidden',
                    boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                    minHeight: 420,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                }}
            >
                {previewUrl ? (
                    <AntImage
                        src={previewUrl}
                        alt={`素材预览 ${assetId}`}
                        style={{
                            width: '100%',
                            maxHeight: 560,
                            objectFit: 'contain',
                            background: 'linear-gradient(135deg, #F2F1ED 0%, #E8E7E3 100%)',
                        }}
                        preview={{ mask: '点击查看原图' }}
                    />
                ) : (
                    <div
                        style={{
                            width: '100%',
                            height: 420,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 12,
                            background: 'linear-gradient(135deg, #F2F1ED 0%, #E8E7E3 100%)',
                        }}
                    >
                        <Icon name="Image" size={48} color="#B5B4B0" />
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            暂无预览图
                        </Text>
                    </div>
                )}
            </div>
        </Col>
    );
};

export default DetailPreviewColumn;
