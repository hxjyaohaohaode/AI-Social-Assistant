/**
 * 智能素材库 — 批量加入聚类 Modal。
 *
 * 设计意图：
 *   将批量加入聚类的弹窗 UI 从主页面抽离，使用 React.lazy 懒加载，
 *   避免首屏渲染时加载非必要的弹窗组件，减少首屏 JS 体积。
 *
 * 行为：
 *   - 打开时由父组件传入 clusters 列表（已通过 listClusters 拉取）
 *   - 列表为空时显示「请先到聚类管理创建聚类」引导文案
 *   - 选中目标聚类后调用 onOk 提交
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { Modal, Select } from 'antd';
import type { SmartAssetCluster } from '@/services/smart-asset';

/** BatchClusterModal 组件 Props */
export interface BatchClusterModalProps {
    /** Modal 是否打开 */
    open: boolean;
    /** 已选中的素材数量（用于提示文案） */
    selectedCount: number;
    /** 聚类列表（由父组件懒加载后传入） */
    clusters: SmartAssetCluster[];
    /** 当前选中的目标聚类 ID */
    targetClusterId: string | undefined;
    /** 目标聚类变更回调 */
    onTargetChange: (id: string | undefined) => void;
    /** 提交中（confirmLoading） */
    submitting: boolean;
    /** 确认提交回调 */
    onOk: () => void;
    /** 取消回调 */
    onCancel: () => void;
}

/** 批量加入聚类 Modal 组件 */
const BatchClusterModal: React.FC<BatchClusterModalProps> = ({
    open,
    selectedCount,
    clusters,
    targetClusterId,
    onTargetChange,
    submitting,
    onOk,
    onCancel,
}) => {
    return (
        <Modal
            title="批量加入聚类"
            open={open}
            onOk={onOk}
            onCancel={onCancel}
            confirmLoading={submitting}
            okText="确认添加"
            cancelText="取消"
        >
            <p style={{ color: 'var(--text-secondary, #6B6A66)', marginBottom: 12 }}>
                将选中的 <strong>{selectedCount}</strong> 个素材添加到聚类：
            </p>
            {clusters.length === 0 ? (
                <p style={{ color: 'var(--text-tertiary, #8E8D89)', fontSize: 13 }}>
                    暂无聚类，请先到「聚类管理」创建聚类后再来添加。
                </p>
            ) : (
                <Select
                    value={targetClusterId}
                    onChange={onTargetChange}
                    style={{ width: '100%' }}
                    placeholder="选择目标聚类"
                    options={clusters.map((c) => ({
                        value: c.id,
                        label: `${c.clusterName}（${c.assetCount} 项）`,
                    }))}
                />
            )}
        </Modal>
    );
};

export default BatchClusterModal;
