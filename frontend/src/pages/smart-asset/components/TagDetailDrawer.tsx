/**
 * 智能素材库标签管理页 — 标签详情 Drawer。
 *
 * 设计意图：
 *   1. 深化层信息：点击标签后展示该标签下的素材列表
 *   2. 玻璃质感容器（第四章 4.2）
 *   3. 通过 buildAssetUrl 兼容缩略图 / 原文件路径
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Card, Col, Drawer, Empty, Image as AntImage, Row, Space, Spin, Tag, Typography } from 'antd';
import Icon from '@/components/Icon';
import {
    TAG_TYPE_LABELS,
    buildAssetUrl,
    type SmartAsset,
} from '@/services/smart-asset';
import type { AssetTagType } from '@/services/smart-asset';
import { TAG_COLOR } from '../constants';
import dayjs from 'dayjs';
import type { AggregatedTag } from './TagsCloud';

const { Text } = Typography;

/** TagDetailDrawer 组件 Props */
export interface TagDetailDrawerProps {
    /** Drawer 是否打开 */
    open: boolean;
    /** 当前查看的标签（null 时仅展示占位标题） */
    detailTag: AggregatedTag | null;
    /** 标签下的素材列表 */
    detailAssets: SmartAsset[];
    /** 是否正在加载素材 */
    loading: boolean;
    /** 关闭回调 */
    onClose: () => void;
}

/** 标签详情 Drawer 组件 */
const TagDetailDrawer: React.FC<TagDetailDrawerProps> = ({
    open,
    detailTag,
    detailAssets,
    loading,
    onClose,
}) => {
    return (
        <Drawer
            title={detailTag ? `标签详情：${detailTag.tagValue}` : '标签详情'}
            open={open}
            onClose={onClose}
            width={720}
        >
            {loading ? (
                <div style={{ textAlign: 'center', padding: 60 }}>
                    <Spin size="large" />
                </div>
            ) : detailAssets.length === 0 ? (
                <Empty description="该标签下暂无素材" />
            ) : (
                <>
                    {detailTag && (
                        <div style={{ marginBottom: 16 }}>
                            <Space wrap>
                                <Tag color={TAG_COLOR[detailTag.tagType as AssetTagType]}>
                                    {TAG_TYPE_LABELS[detailTag.tagType as AssetTagType]}
                                </Tag>
                                <Tag>{detailTag.count} 项素材</Tag>
                                <Tag>{detailTag.tagValue}</Tag>
                            </Space>
                        </div>
                    )}
                    <Row gutter={[12, 12]}>
                        {detailAssets.map((asset) => {
                            const url = buildAssetUrl(asset.thumbnailPath) || buildAssetUrl(asset.filePath);
                            return (
                                <Col key={asset.id} xs={12} md={8}>
                                    <Card
                                        size="small"
                                        hoverable
                                        cover={
                                            url ? (
                                                <AntImage
                                                    src={url}
                                                    alt={asset.id}
                                                    style={{ height: 120, objectFit: 'cover' }}
                                                    preview={false}
                                                />
                                            ) : (
                                                <div
                                                    style={{
                                                        height: 120,
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        background: '#F2F1ED',
                                                    }}
                                                >
                                                    <Icon
                                                        name={asset.type === 'image' ? 'Image' : 'Video'}
                                                        size={28}
                                                        color="#B5B4B0"
                                                    />
                                                </div>
                                            )
                                        }
                                    >
                                        <Card.Meta
                                            title={
                                                <Text type="secondary" style={{ fontSize: 12 }}>
                                                    {asset.type === 'image' ? '图片' : '视频'}
                                                </Text>
                                            }
                                            description={
                                                <Text type="secondary" style={{ fontSize: 11 }}>
                                                    {dayjs(asset.createdAt).format('MM-DD HH:mm')}
                                                </Text>
                                            }
                                        />
                                    </Card>
                                </Col>
                            );
                        })}
                    </Row>
                </>
            )}
        </Drawer>
    );
};

export default TagDetailDrawer;
