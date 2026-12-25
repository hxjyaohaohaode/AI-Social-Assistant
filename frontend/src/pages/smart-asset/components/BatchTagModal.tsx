/**
 * 智能素材库 — 批量打标签 Modal。
 *
 * 设计意图：
 *   将批量打标签的弹窗 UI 从主页面抽离，使用 React.lazy 懒加载，
 *   避免首屏渲染时加载非必要的弹窗组件，减少首屏 JS 体积。
 *
 * 标签维度：与后端 AssetTagType 11 维一致（人物/场景/动作/道具/情绪/品牌/时间/光线/构图/风格/自定义）
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { Input, Modal, Select, Space } from 'antd';
import type { AssetTagType } from '@/services/smart-asset';
import { TAG_TYPE_OPTIONS } from '../constants';

/** BatchTagModal 组件 Props */
export interface BatchTagModalProps {
    /** Modal 是否打开 */
    open: boolean;
    /** 已选中的素材数量（用于提示文案） */
    selectedCount: number;
    /** 当前标签值 */
    value: string;
    /** 标签值变更回调 */
    onValueChange: (val: string) => void;
    /** 当前标签类型 */
    tagType: AssetTagType;
    /** 标签类型变更回调 */
    onTagTypeChange: (t: AssetTagType) => void;
    /** 提交中（confirmLoading） */
    submitting: boolean;
    /** 确认提交回调 */
    onOk: () => void;
    /** 取消回调 */
    onCancel: () => void;
}

/** 批量打标签 Modal 组件 */
const BatchTagModal: React.FC<BatchTagModalProps> = ({
    open,
    selectedCount,
    value,
    onValueChange,
    tagType,
    onTagTypeChange,
    submitting,
    onOk,
    onCancel,
}) => {
    return (
        <Modal
            title="批量打标签"
            open={open}
            onOk={onOk}
            onCancel={onCancel}
            confirmLoading={submitting}
            okText="确认添加"
            cancelText="取消"
        >
            <p style={{ color: 'var(--text-secondary, #6B6A66)', marginBottom: 12 }}>
                将为选中的 <strong>{selectedCount}</strong> 个素材添加标签：
            </p>
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <Select
                    value={tagType}
                    onChange={(v) => onTagTypeChange(v as AssetTagType)}
                    style={{ width: '100%' }}
                    options={TAG_TYPE_OPTIONS}
                />
                <Input
                    value={value}
                    onChange={(e) => onValueChange(e.target.value)}
                    placeholder="请输入标签值，如：小虎子、室内、跑"
                    autoFocus
                />
            </Space>
        </Modal>
    );
};

export default BatchTagModal;
