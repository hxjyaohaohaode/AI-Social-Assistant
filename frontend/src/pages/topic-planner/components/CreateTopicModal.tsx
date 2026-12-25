/**
 * 选题规划页 - 创建选题 Modal。
 *
 * 设计意图：
 *   支持两种入口：手动创建 / 从采集热点创建。
 *   当 referencedCollection 非空时，自动预填标题/描述/平台/关键词/差异化角度。
 *
 * 后端接口：POST /api/topics（createTopic）
 */

import React from 'react';
import { Col, Form, Input, Modal, Row, Select, Space, Tag } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { CollectedContent } from '@/services/collection';
import type { CreateTopicFormValues } from '../types';
import { PLATFORM_OPTIONS } from '../constants';

interface CreateTopicModalProps {
    open: boolean;
    confirming: boolean;
    referencedCollection: CollectedContent | null;
    form: ReturnType<typeof Form.useForm<CreateTopicFormValues>>[0];
    onOk: () => void;
    onCancel: () => void;
}

const CreateTopicModal: React.FC<CreateTopicModalProps> = ({
    open,
    confirming,
    referencedCollection,
    form,
    onOk,
    onCancel,
}) => {
    return (
        <Modal
            title={
                <Space>
                    <PlusOutlined />
                    <span>{referencedCollection ? '从采集热点创建选题' : '手动创建选题'}</span>
                    {referencedCollection && (
                        <Tag color="orange" style={{ marginLeft: 8 }}>
                            引用：{referencedCollection.title?.slice(0, 12) || '采集记录'}
                        </Tag>
                    )}
                </Space>
            }
            open={open}
            onOk={onOk}
            onCancel={onCancel}
            confirmLoading={confirming}
            okText="创建选题"
            cancelText="取消"
            width={640}
            destroyOnClose
        >
            <Form form={form} layout="vertical" initialValues={{ platform: 'douyin' }}>
                <Form.Item
                    name="title"
                    label="选题标题"
                    rules={[
                        { required: true, message: '请输入选题标题' },
                        { max: 100, message: '标题不超过 100 字' },
                    ]}
                >
                    <Input placeholder="如：5个高效时间管理技巧" showCount maxLength={100} />
                </Form.Item>
                <Form.Item
                    name="description"
                    label="参考内容 / 描述"
                    rules={[{ required: true, message: '请输入选题描述' }]}
                >
                    <Input.TextArea
                        placeholder="描述选题的背景、参考素材、核心观点等..."
                        autoSize={{ minRows: 3, maxRows: 6 }}
                        maxLength={1000}
                        showCount
                    />
                </Form.Item>
                <Row gutter={16}>
                    <Col span={12}>
                        <Form.Item
                            name="platform"
                            label="目标平台"
                            rules={[{ required: true, message: '请选择目标平台' }]}
                        >
                            <Select options={PLATFORM_OPTIONS as unknown as { value: string; label: string }[]} />
                        </Form.Item>
                    </Col>
                    <Col span={12}>
                        <Form.Item name="targetAudience" label="目标受众（可选）">
                            <Input placeholder="如：25-35岁女性白领" />
                        </Form.Item>
                    </Col>
                </Row>
                <Form.Item name="keywords" label="核心关键词（可选）">
                    <Select
                        mode="tags"
                        placeholder="输入关键词后按回车添加，将从采集记录预填"
                        tokenSeparators={[',', ' ']}
                    />
                </Form.Item>
                <Form.Item name="differentiation" label="差异化角度（可选）">
                    <Input.TextArea
                        placeholder="说明本选题与同类内容的差异点..."
                        autoSize={{ minRows: 2, maxRows: 4 }}
                        maxLength={500}
                    />
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default CreateTopicModal;
