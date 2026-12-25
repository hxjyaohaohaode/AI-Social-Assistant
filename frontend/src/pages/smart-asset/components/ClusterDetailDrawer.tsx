/**
 * 智能素材库聚类管理页 — 聚类详情 Drawer。
 *
 * 设计意图：
 *   1. 深化层信息：展示该聚类下的全部素材
 *   2. 玻璃质感 + 浅色基底（第四章 4.2 / 第二章 2.1）
 *   3. 通过 buildAssetUrl 兼容缩略图 / 原文件路径
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Card, Col, Drawer, Empty, Image as AntImage, Row, Space, Spin, Tag, Typography } from 'antd';
import Icon from '@/components/Icon';
import {
    CLUSTER_TYPE_LABELS,
    buildAssetUrl,
    type SmartAsset,
    type SmartAssetCluster,
} from '@/services/smart-asset';
import { CLUSTER_COLOR } from '../constants';
import dayjs from 'dayjs';

const { Text } = Typography;

/** ClusterDetailDrawer 组件 Props */
export interface ClusterDetailDrawerProps {
    /** Drawer 是否打开 */
    open: boolean;
    /** 当前聚类（null 时仅展示占位标题） */
    cluster: SmartAssetCluster | null;
    /** 聚类下的素材列表 */
    assets: SmartAsset[];
    /** 是否正在加载素材 */
    loading: boolean;
    /** 关闭回调 */
    onClose: () => void;
}

/** 聚类详情 Drawer 组件 */
const ClusterDetailDrawer: React.FC<ClusterDetailDrawerProps> = ({
    open,
    cluster,
    assets,
    loading,
    onClose,
}) => {
    return (
        <Drawer
            title={cluster ? `聚类详情：${cluster.clusterName}` : '聚类详情'}
            open={open}
            onClose={onClose}
            width={720}
        >
            {loading ? (
                <div style={{ textAlign: 'center', padding: 60 }}>
                    <Spin size="large" />
                </div>
            ) : assets.length === 0 ? (
                <Empty description="该聚类下暂无素材" />
            ) : (
                <>
                    {cluster && (
                        <div style={{ marginBottom: 16 }}>
                            <Space wrap>
                                <Tag color={CLUSTER_COLOR[cluster.clusterType]}>
                                    {CLUSTER_TYPE_LABELS[cluster.clusterType]}
                                </Tag>
                                <Tag>{cluster.assetCount} 项素材</Tag>
                                {cluster.description && (
                                    <Text type="secondary">{cluster.description}</Text>
                                )}
                            </Space>
                        </div>
                    )}
                    <Row gutter={[12, 12]}>
                        {assets.map((asset) => {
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

export default ClusterDetailDrawer;
