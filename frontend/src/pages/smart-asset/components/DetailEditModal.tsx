/**
 * 智能素材库详情页 — 编辑元数据 Modal。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 深化层信息：通过 JSON 文本域直接编辑素材 metadata（第一章 1.3）
 *   2. 与 CreateClusterModal 保持一致的 Modal 结构与 Form 用法
 *   3. 浅色基底：使用 antd 默认 Modal 浅色风格，禁用纯白覆盖层
 *   4. 校验提示：合法 JSON 才能提交，否则父组件捕获并 message.error
 *
 * 字段说明：
 *   - metadata：JSON 字符串，由父组件 form.setFieldsValue 写入，
 *     提交时由父组件 form.validateFields 读取并 JSON.parse。
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Form, Input, Modal, Typography } from 'antd';
import type { FormInstance } from 'antd';

const { Text } = Typography;

/** DetailEditModal 组件 Props */
export interface DetailEditModalProps {
    /** Modal 是否打开 */
    open: boolean;
    /** Form 实例（由父组件控制，便于读取/重置） */
    form: FormInstance;
    /** 提交中（confirmLoading） */
    submitting: boolean;
    /** 确认提交回调 */
    onOk: () => void;
    /** 取消回调 */
    onCancel: () => void;
}

/** 编辑元数据 Modal 组件 */
const DetailEditModal: React.FC<DetailEditModalProps> = ({
    open,
    form,
    submitting,
    onOk,
    onCancel,
}) => {
    return (
        <Modal
            title="编辑元数据"
            open={open}
            onCancel={onCancel}
            onOk={onOk}
            confirmLoading={submitting}
            okText="保存"
            cancelText="取消"
            width={560}
            destroyOnClose
        >
            <Form form={form} layout="vertical" preserve={false}>
                <Form.Item
                    name="metadata"
                    label="元数据（JSON 格式）"
                    extra={
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            请输入合法的 JSON 对象，如 {`{"width": 1920, "height": 1080}`}
                        </Text>
                    }
                    rules={[
                        {
                            validator: (_, value: string) => {
                                if (!value || !value.trim()) return Promise.resolve();
                                try {
                                    const parsed = JSON.parse(value);
                                    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                                        return Promise.reject(new Error('元数据必须是 JSON 对象'));
                                    }
                                    return Promise.resolve();
                                } catch {
                                    return Promise.reject(new Error('JSON 格式不合法'));
                                }
                            },
                        },
                    ]}
                >
                    <Input.TextArea
                        rows={10}
                        placeholder='{"width": 1920, "height": 1080}'
                        style={{
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                            fontSize: 12,
                            borderRadius: 8,
                        }}
                    />
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default DetailEditModal;
