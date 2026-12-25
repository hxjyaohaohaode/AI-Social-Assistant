/**
 * 智能素材库聚类管理页 — 创建聚类 Modal。
 *
 * 设计意图：
 *   1. 表单包含：聚类名称 / 聚类类型 / 描述 / 素材 ID 列表
 *   2. 素材 ID 通过 Select tags 模式输入（回车或逗号分隔）
 *   3. 与已存在的 BatchClusterModal（批量加入已有聚类）区分：本组件用于「新建聚类」
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Form, Input, Modal, Select, Typography } from 'antd';
import type { FormInstance } from 'antd';
import {
    CLUSTER_TYPE_LABELS,
    type ClusterType,
} from '@/services/smart-asset';

const { Text } = Typography;

/** CreateClusterModal 组件 Props */
export interface CreateClusterModalProps {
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

/**
 * 静态类型选项（避免每次渲染都重新构建）。
 * 直接基于 CLUSTER_TYPE_LABELS 派生，保证与后端类型枚举一致。
 */
const CLUSTER_OPTIONS = (Object.keys(CLUSTER_TYPE_LABELS) as ClusterType[]).map((t) => ({
    label: CLUSTER_TYPE_LABELS[t],
    value: t,
}));

/** 创建聚类 Modal 组件 */
const CreateClusterModal: React.FC<CreateClusterModalProps> = ({
    open,
    form,
    submitting,
    onOk,
    onCancel,
}) => {
    return (
        <Modal
            title="创建聚类"
            open={open}
            onCancel={onCancel}
            onOk={onOk}
            confirmLoading={submitting}
            okText="创建"
            cancelText="取消"
            width={560}
            destroyOnClose
        >
            <Form form={form} layout="vertical" preserve={false}>
                <Form.Item
                    name="clusterName"
                    label="聚类名称"
                    rules={[{ required: true, message: '请输入聚类名称' }]}
                >
                    <Input placeholder="如：小虎子 IP 矩阵" />
                </Form.Item>
                <Form.Item
                    name="clusterType"
                    label="聚类类型"
                    rules={[{ required: true, message: '请选择聚类类型' }]}
                >
                    <Select placeholder="选择聚类类型" options={CLUSTER_OPTIONS} />
                </Form.Item>
                <Form.Item name="description" label="描述">
                    <Input.TextArea rows={2} placeholder="可选，描述聚类的目的与用途" />
                </Form.Item>
                <Form.Item
                    name="assetIds"
                    label="素材 ID"
                    rules={[{ required: true, message: '请至少输入一个素材 ID' }]}
                    extra={
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            输入素材 ID（用回车或逗号分隔），素材 ID 可在素材市场详情页查看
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
            </Form>
        </Modal>
    );
};

export default CreateClusterModal;
