/**
 * 选题规划页 - 基于热点生成选题 Modal。
 *
 * 设计意图（Task 11.2）：
 *   1. 从采集热点列表中勾选 1-10 条记录
 *   2. 调用后端 generateTopicsFromHotspots 接口，由 AI 基于热点生成选题
 *   3. 选中态使用暖橙色高光 rgba(232,168,56,0.06)
 *
 * 后端接口：POST /api/topics/generate-from-hotspots
 */

import React from 'react';
import {
    Alert, Avatar, Button, Checkbox, Col, Empty, InputNumber, List, Modal, Row, Select, Space, Spin, Tag, Typography,
} from 'antd';
import { FireOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { CollectedContent } from '@/services/collection';
import { PLATFORM_OPTIONS, platformLabel } from '../constants';

const { Text } = Typography;

interface HotspotModalProps {
    open: boolean;
    confirming: boolean;
    collections: CollectedContent[];
    collectionsLoading: boolean;
    selectedIds: string[];
    hotspotPlatform: string;
    hotspotCount: number;
    onSelectedIdsChange: (next: string[]) => void;
    onPlatformChange: (platform: string) => void;
    onCountChange: (count: number) => void;
    onRefreshCollections: () => void;
    onOk: () => void;
    onCancel: () => void;
}

const HotspotModal: React.FC<HotspotModalProps> = ({
    open,
    confirming,
    collections,
    collectionsLoading,
    selectedIds,
    hotspotPlatform,
    hotspotCount,
    onSelectedIdsChange,
    onPlatformChange,
    onCountChange,
    onRefreshCollections,
    onOk,
    onCancel,
}) => {
    return (
        <Modal
            title={
                <Space>
                    <ThunderboltOutlined style={{ color: '#e8a838' }} />
                    <span>基于采集热点生成选题</span>
                </Space>
            }
            open={open}
            onOk={onOk}
            onCancel={onCancel}
            confirmLoading={confirming}
            okText="生成选题"
            cancelText="取消"
            width={720}
            destroyOnClose
        >
            <div style={{ marginBottom: 16 }}>
                <Alert
                    type="info"
                    showIcon
                    message="从下方采集热点列表中勾选 1-10 条记录，AI 将基于这些热点生成对应数量的选题建议"
                    style={{ borderRadius: 8 }}
                />
            </div>
            <Row gutter={16} style={{ marginBottom: 16 }}>
                <Col span={10}>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>目标平台（可选）</Text>
                    <Select
                        value={hotspotPlatform || undefined}
                        onChange={(v) => onPlatformChange(v ?? '')}
                        style={{ width: '100%' }}
                        allowClear
                        placeholder="不限制，AI 自行选择"
                        options={PLATFORM_OPTIONS as unknown as { value: string; label: string }[]}
                    />
                </Col>
                <Col span={10}>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>生成数量（1-10）</Text>
                    <InputNumber
                        min={1}
                        max={10}
                        value={hotspotCount}
                        onChange={(v) => onCountChange(v || 5)}
                        style={{ width: '100%' }}
                    />
                </Col>
                <Col span={4} style={{ display: 'flex', alignItems: 'flex-end' }}>
                    <Button
                        type="link"
                        onClick={onRefreshCollections}
                        loading={collectionsLoading}
                    >
                        刷新列表
                    </Button>
                </Col>
            </Row>
            <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                已选择 {selectedIds.length} 条热点
            </Text>
            <Spin spinning={collectionsLoading}>
                {collections.length === 0 && !collectionsLoading ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无采集热点，请先前往数据采集模块采集内容" />
                ) : (
                    <List
                        dataSource={collections}
                        style={{ maxHeight: 360, overflow: 'auto', border: '1px solid rgba(26,26,30,0.06)', borderRadius: 8 }}
                        renderItem={(item) => {
                            const checked = selectedIds.includes(item.id);
                            return (
                                <List.Item
                                    key={item.id}
                                    style={{
                                        padding: '10px 12px',
                                        cursor: 'pointer',
                                        background: checked ? 'rgba(232, 168, 56, 0.06)' : 'transparent',
                                    }}
                                    onClick={() => {
                                        onSelectedIdsChange(
                                            selectedIds.includes(item.id)
                                                ? selectedIds.filter((id) => id !== item.id)
                                                : [...selectedIds, item.id],
                                        );
                                    }}
                                >
                                    <Space align="start" style={{ width: '100%' }}>
                                        <Checkbox checked={checked} style={{ marginTop: 4 }} />
                                        <List.Item.Meta
                                            avatar={
                                                item.coverUrl
                                                    ? <Avatar shape="square" size={40} src={item.coverUrl} />
                                                    : <Avatar shape="square" size={40} icon={<FireOutlined />} />
                                            }
                                            title={
                                                <Space size={6}>
                                                    <Text ellipsis style={{ maxWidth: 380, fontSize: 13 }}>
                                                        {item.title || '(无标题)'}
                                                    </Text>
                                                    <Tag style={{ fontSize: 11 }}>{platformLabel(item.platform)}</Tag>
                                                </Space>
                                            }
                                            description={
                                                <Text type="secondary" ellipsis style={{ maxWidth: 480, fontSize: 11 }}>
                                                    {item.description || '(无描述)'}
                                                </Text>
                                            }
                                        />
                                    </Space>
                                </List.Item>
                            );
                        }}
                    />
                )}
            </Spin>
        </Modal>
    );
};

export default HotspotModal;
