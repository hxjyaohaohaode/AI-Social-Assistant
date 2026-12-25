/**
 * 智能素材库 — 数据与批量操作钩子。
 *
 * 设计意图：将主组件的数据加载、筛选状态、批量操作（打标签/删除/聚类/导出）
 *   与对应的事件回调集中到一个 hook，使主组件专注于布局编排。
 *
 * 依赖：antd App 上下文 / 服务层 listSmartAssets / batchTags / batchDeleteAssets
 *   / batchAddToCluster / exportSmartAssets / listClusters / softDeleteSmartAsset
 * 信息时效：截至 2026-07-19
 */
import { useCallback, useEffect, useState } from 'react';
import { App, Modal } from 'antd';
import {
    listSmartAssets, softDeleteSmartAsset, batchTags, batchDeleteAssets,
    batchAddToCluster, exportSmartAssets, listClusters,
    type SmartAsset, type SmartAssetType, type AssetTagType, type SmartAssetCluster,
} from '@/services/smart-asset';
import { extractErr } from '../utils';

/** useAssets 钩子返回值 */
export interface UseAssetsResult {
    // 列表数据
    data: SmartAsset[];
    loading: boolean;
    total: number;
    page: number;
    pageSize: number;
    setPage: (p: number) => void;
    fetchData: () => Promise<void>;
    // 筛选状态
    keyword: string;
    setKeyword: (s: string) => void;
    tagInput: string;
    setTagInput: (s: string) => void;
    activeTags: string[];
    activeType: 'all' | SmartAssetType;
    setActiveType: (t: 'all' | SmartAssetType) => void;
    handleAddTag: () => void;
    handleRemoveTag: (tag: string) => void;
    // 批量选择
    selectedIds: string[];
    setSelectedIds: (ids: string[]) => void;
    toggleSelect: (id: string) => void;
    // 批量打标签 Modal
    batchTagOpen: boolean;
    setBatchTagOpen: (b: boolean) => void;
    batchTagValue: string;
    setBatchTagValue: (s: string) => void;
    batchTagType: AssetTagType;
    setBatchTagType: (t: AssetTagType) => void;
    batchTagSubmitting: boolean;
    openBatchTagModal: () => void;
    submitBatchTag: () => Promise<void>;
    // 批量加入聚类 Modal
    batchClusterOpen: boolean;
    setBatchClusterOpen: (b: boolean) => void;
    clusters: SmartAssetCluster[];
    targetClusterId: string | undefined;
    setTargetClusterId: (id: string | undefined) => void;
    batchClusterSubmitting: boolean;
    openBatchClusterModal: () => Promise<void>;
    submitBatchCluster: () => Promise<void>;
    // 批量导出 / 批量删除 / 单卡删除
    batchExportLoading: boolean;
    handleBatchExport: () => Promise<void>;
    handleBatchDelete: () => void;
    handleDelete: (asset: SmartAsset) => void;
}

const PAGE_SIZE = 24;

/** 素材数据与批量操作钩子 */
export const useAssets = (): UseAssetsResult => {
    const { message, modal } = App.useApp();
    // 列表数据
    const [data, setData] = useState<SmartAsset[]>([]);
    const [loading, setLoading] = useState(true);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    // 筛选状态
    const [keyword, setKeyword] = useState('');
    const [tagInput, setTagInput] = useState('');
    const [activeTags, setActiveTags] = useState<string[]>([]);
    const [activeType, setActiveType] = useState<'all' | SmartAssetType>('all');
    // 批量选择
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    // 批量打标签 / 加入聚类 / 导出
    const [batchTagOpen, setBatchTagOpen] = useState(false);
    const [batchTagValue, setBatchTagValue] = useState('');
    const [batchTagType, setBatchTagType] = useState<AssetTagType>('custom');
    const [batchTagSubmitting, setBatchTagSubmitting] = useState(false);
    const [batchClusterOpen, setBatchClusterOpen] = useState(false);
    const [clusters, setClusters] = useState<SmartAssetCluster[]>([]);
    const [targetClusterId, setTargetClusterId] = useState<string | undefined>();
    const [batchClusterSubmitting, setBatchClusterSubmitting] = useState(false);
    const [batchExportLoading, setBatchExportLoading] = useState(false);

    /** 拉取素材列表 */
    const fetchData = useCallback(async () => {
        setLoading(true);
        try {
            const result = await listSmartAssets({
                type: activeType === 'all' ? undefined : activeType,
                tags: activeTags.length > 0 ? activeTags : undefined,
                page,
                pageSize: PAGE_SIZE,
            });
            setData(result.items ?? []);
            setTotal(result.total ?? 0);
        } catch (err) {
            message.error(`加载素材失败：${extractErr(err)}`);
        } finally {
            setLoading(false);
        }
    }, [activeType, activeTags, page, message]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    /** 添加标签筛选 */
    const handleAddTag = useCallback(() => {
        const trimmed = tagInput.trim();
        if (!trimmed) return;
        if (activeTags.includes(trimmed)) {
            setTagInput('');
            return;
        }
        setActiveTags((prev) => [...prev, trimmed]);
        setTagInput('');
        setPage(1);
    }, [tagInput, activeTags]);

    /** 移除标签筛选 */
    const handleRemoveTag = useCallback((tag: string) => {
        setActiveTags((prev) => prev.filter((t) => t !== tag));
        setPage(1);
    }, []);

    /** 切换单个选中 */
    const toggleSelect = useCallback((id: string) => {
        setSelectedIds((prev) => prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]);
    }, []);

    /** 打开批量打标签 Modal */
    const openBatchTagModal = useCallback(() => {
        if (selectedIds.length === 0) {
            message.warning('请先选择要打标签的素材');
            return;
        }
        setBatchTagValue('');
        setBatchTagType('custom');
        setBatchTagOpen(true);
    }, [selectedIds.length, message]);

    /** 提交批量打标签 */
    const submitBatchTag = useCallback(async () => {
        const trimmed = batchTagValue.trim();
        if (!trimmed) {
            message.warning('请输入标签值');
            return;
        }
        setBatchTagSubmitting(true);
        try {
            const result = await batchTags({
                assetIds: selectedIds,
                tags: [{ tagType: batchTagType, tagValue: trimmed, source: 'manual' }],
            });
            message.success(`已为 ${result.count} 个素材添加标签`);
            setBatchTagOpen(false);
            setSelectedIds([]);
            await fetchData();
        } catch (err) {
            message.error(`批量打标签失败：${extractErr(err)}`);
        } finally {
            setBatchTagSubmitting(false);
        }
    }, [batchTagValue, batchTagType, selectedIds, message, fetchData]);

    /** 批量删除（走回收站）— 二次确认 */
    const handleBatchDelete = useCallback(() => {
        if (selectedIds.length === 0) {
            message.warning('请先选择要删除的素材');
            return;
        }
        modal.confirm({
            title: '批量删除素材',
            content: `确定将选中的 ${selectedIds.length} 个素材移入回收站吗？回收站中保留 30 天后自动彻底删除，期间可手动恢复。`,
            okText: '移入回收站',
            cancelText: '取消',
            okButtonProps: { danger: true },
            onOk: async () => {
                try {
                    const result = await batchDeleteAssets({ ids: selectedIds });
                    message.success(`已移入回收站 ${result.deleted} 项${result.failed > 0 ? `，失败 ${result.failed} 项` : ''}`);
                    setSelectedIds([]);
                    await fetchData();
                } catch (err) {
                    message.error(`批量删除失败：${extractErr(err)}`);
                }
            },
        });
    }, [selectedIds, modal, message, fetchData]);

    /** 打开批量加入聚类 Modal — 同时拉取聚类列表 */
    const openBatchClusterModal = useCallback(async () => {
        if (selectedIds.length === 0) {
            message.warning('请先选择要加入聚类的素材');
            return;
        }
        try {
            const list = await listClusters();
            setClusters(list);
            setTargetClusterId(list[0]?.id);
            setBatchClusterOpen(true);
        } catch (err) {
            message.error(`加载聚类列表失败：${extractErr(err)}`);
        }
    }, [selectedIds.length, message]);

    /** 提交批量加入聚类 */
    const submitBatchCluster = useCallback(async () => {
        if (!targetClusterId) {
            message.warning('请选择目标聚类');
            return;
        }
        setBatchClusterSubmitting(true);
        try {
            const result = await batchAddToCluster({
                clusterId: targetClusterId,
                assetIds: selectedIds,
            });
            message.success(`已添加 ${result.added} 个素材到聚类${result.failed > 0 ? `，失败 ${result.failed} 项` : ''}`);
            setBatchClusterOpen(false);
            setSelectedIds([]);
        } catch (err) {
            message.error(`批量加入聚类失败：${extractErr(err)}`);
        } finally {
            setBatchClusterSubmitting(false);
        }
    }, [targetClusterId, selectedIds, message]);

    /** 批量导出 CSV */
    const handleBatchExport = useCallback(async () => {
        if (selectedIds.length === 0) {
            message.warning('请先选择要导出的素材');
            return;
        }
        setBatchExportLoading(true);
        try {
            const blob = await exportSmartAssets(selectedIds);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `smart-assets-export-${Date.now()}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            message.success(`已导出 ${selectedIds.length} 个素材元数据`);
        } catch (err) {
            message.error(`导出失败：${extractErr(err)}`);
        } finally {
            setBatchExportLoading(false);
        }
    }, [selectedIds, message]);

    /** 软删除单张素材（二次确认，走回收站） */
    const handleDelete = useCallback((asset: SmartAsset) => {
        Modal.confirm({
            title: '确认删除此素材？',
            content: '素材将移入回收站，30 天内可恢复。',
            okText: '删除',
            cancelText: '取消',
            okButtonProps: { danger: true },
            onOk: async () => {
                try {
                    await softDeleteSmartAsset(asset.id);
                    message.success('素材已移入回收站');
                    await fetchData();
                } catch (err) {
                    message.error(`删除失败：${extractErr(err)}`);
                }
            },
        });
    }, [message, fetchData]);

    return {
        data, loading, total, page, pageSize: PAGE_SIZE, setPage, fetchData,
        keyword, setKeyword, tagInput, setTagInput, activeTags, activeType, setActiveType,
        handleAddTag, handleRemoveTag, selectedIds, setSelectedIds, toggleSelect,
        batchTagOpen, setBatchTagOpen, batchTagValue, setBatchTagValue,
        batchTagType, setBatchTagType, batchTagSubmitting, openBatchTagModal, submitBatchTag,
        batchClusterOpen, setBatchClusterOpen, clusters, targetClusterId, setTargetClusterId,
        batchClusterSubmitting, openBatchClusterModal, submitBatchCluster,
        batchExportLoading, handleBatchExport, handleBatchDelete, handleDelete,
    };
};
