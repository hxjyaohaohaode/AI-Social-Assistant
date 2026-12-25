/**
 * 智能素材库标签管理页 — 批量打标签 Modal。
 *
 * 设计意图：
 *   1. 深化层信息：支持多素材 ID + 多标签维度批量打标签
 *   2. Form.List 动态添加多个标签行（人物/场景/动作等多维度同时打标）
 *   3. 玻璃质感容器（第四章 4.2）
 *
 * 与已有 BatchTagModal 的区别：
 *   - BatchTagModal（素材市场用）：单标签维度 + 单标签值
 *   - TagsBatchModal（标签管理页用）：多素材 ID + 多标签维度 + 多标签值
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Button, Col, Form, Input, Modal, Row, Select, Typography } from 'antd';
import type { FormInstance } from 'antd';
import Icon from '@/components/Icon';
import type { AssetTagType } from '@/services/smart-asset';
import { TAG_TYPE_OPTIONS } from '../constants';

const { Text } = Typography;

/** TagsBatchModal 组件 Props */
export interface TagsBatchModalProps {
    /** Modal 是否打开 */
    open: boolean;
    /** 由父组件 useForm 创建并控制表单实例 */
    form: FormInstance;
    /** 提交中（confirmLoading） */
    submitting: boolean;
    /** 确认提交回调（父组件负责 validateFields + 调接口） */
    onOk: () => void;
    /** 取消回调（父组件负责 resetFields） */
    onCancel: () => void;
}

/** 批量打标签 Modal 组件 */
const TagsBatchModal: React.FC<TagsBatchModalProps> = ({
    open,
    form,
    submitting,
    onOk,
    onCancel,
}) => {
    return (
        <Modal
            title="批量打标签"
            open={open}
            onCancel={onCancel}
            onOk={onOk}
            confirmLoading={submitting}
            okText="提交"
            cancelText="取消"
            width={580}
            destroyOnClose
        >
            <Form form={form} layout="vertical" preserve={false}>
                <Form.Item
                    name="assetIds"
                    label="素材 ID 列表"
                    rules={[{ required: true, message: '请至少输入一个素材 ID' }]}
                    extra={
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            输入或粘贴素材 ID（用回车或逗号分隔），可在素材市场详情页查看 ID
                        </Text>
                    }
                >
                    <Select
                        mode="tags"
                        placeholder="粘贴素材 ID"
                        tokenSeparators={[',', ' ']}
                        open={false}
                    />
                </Form.Item>
                <Form.List name="tags" initialValue={[{ tagType: 'person' as AssetTagType, tagValue: '' }]}>
                    {(fields, { add, remove }) => (
                        <>
                            {fields.map((field) => (
                                <Row key={field.key} gutter={8} align="middle">
                                    <Col span={9}>
                                        <Form.Item
                                            name={[field.name, 'tagType']}
                                            rules={[{ required: true, message: '选择维度' }]}
                                            style={{ marginBottom: 8 }}
                                        >
                                            <Select
                                                placeholder="标签维度"
                                                options={TAG_TYPE_OPTIONS}
                                            />
                                        </Form.Item>
                                    </Col>
                                    <Col span={11}>
                                        <Form.Item
                                            name={[field.name, 'tagValue']}
                                            rules={[{ required: true, message: '输入标签值' }]}
                                            style={{ marginBottom: 8 }}
                                        >
                                            <Input placeholder="标签值，如「小虎子」" />
                                        </Form.Item>
                                    </Col>
                                    <Col span={4}>
                                        {fields.length > 1 && (
                                            <Button
                                                type="text"
                                                danger
                                                icon={React.createElement(Icon, { name: 'Trash' })}
                                                onClick={() => remove(field.name)}
                                            />
                                        )}
                                    </Col>
                                </Row>
                            ))}
                            <Button
                                type="dashed"
                                icon={React.createElement(Icon, { name: 'Plus' })}
                                onClick={() => add({ tagType: 'custom', tagValue: '' })}
                                block
                            >
                                添加一个标签
                            </Button>
                        </>
                    )}
                </Form.List>
            </Form>
        </Modal>
    );
};

export default TagsBatchModal;
