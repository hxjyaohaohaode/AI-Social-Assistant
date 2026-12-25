/**
 * 智能素材库 — 标签管理页
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层：按 11 维标签类型筛选（TagsHeader）
 *   2. 展开层：标签云展示，按 tagType 分组（TagsCloud）
 *   3. 深化层：点击标签展开 Drawer 显示该标签下的素材列表（TagDetailDrawer）
 *   4. 批量打标签：Modal 输入素材 ID + 多个标签（TagsBatchModal）
 *   5. 浅色配色，无边框设计，玻璃质感容器，错落布局，Spring 动效
 *
 * 后端接口：
 *   - GET /api/smart-assets（拉取一批素材用于聚合标签云）
 *   - POST /api/smart-assets/batch-tags（批量打标签）
 *
 * 限制说明：当前后端未提供「全量标签聚合」接口，本页通过拉取近 200 条素材
 * 并按 tagType/tagValue 聚合展示标签云，已能满足「发现/检索标签」的核心诉求。
 *
 * 信息时效：截至 2026-07-23
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Form, Spin } from 'antd';
import {
    listSmartAssets,
    batchTags,
    type SmartAsset,
    type AssetTagType,
    type BatchTagItem,
} from '@/services/smart-asset';
import { extractErr } from './utils';
import TagsHeader from './components/TagsHeader';
import TagsCloud, { type AggregatedTag } from './components/TagsCloud';
import TagDetailDrawer from './components/TagDetailDrawer';
import TagsBatchModal from './components/TagsBatchModal';

const TagsPage: React.FC = () => {
    const { message } = App.useApp();
    const [assets, setAssets] = useState<SmartAsset[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeType, setActiveType] = useState<'all' | AssetTagType>('all');
    const [batchVisible, setBatchVisible] = useState(false);
    const [batchSubmitting, setBatchSubmitting] = useState(false);
    const [form] = Form.useForm();
    // 标签详情 Drawer
    const [detailVisible, setDetailVisible] = useState(false);
    const [detailTag, setDetailTag] = useState<AggregatedTag | null>(null);
    const [detailAssets, setDetailAssets] = useState<SmartAsset[]>([]);
    const [detailLoading, setDetailLoading] = useState(false);

    /** 拉取素材列表（拉取较多以便聚合出可用标签云） */
    const fetchAssets = useCallback(async () => {
        setLoading(true);
        try {
            const res = await listSmartAssets({ page: 1, pageSize: 200 });
            setAssets(res.items ?? []);
        } catch (err) {
            message.error(`加载素材失败：${extractErr(err)}`);
        } finally {
            setLoading(false);
        }
    }, [message]);

    useEffect(() => {
        fetchAssets();
    }, [fetchAssets]);

    /** 对所有素材按 tagType/tagValue 聚合（通过 asset.metadata.tags 字段） */
    const aggregatedTags = useMemo<AggregatedTag[]>(() => {
        const map = new Map<string, AggregatedTag>();
        for (const asset of assets) {
            const tagArr = asset.metadata?.tags as Array<{
                tagType: AssetTagType;
                tagValue: string;
            }> | undefined;
            if (!tagArr || !Array.isArray(tagArr)) continue;
            for (const t of tagArr) {
                if (!t.tagType || !t.tagValue) continue;
                const key = `${t.tagType}__${t.tagValue}`;
                const existing = map.get(key);
                if (existing) {
                    existing.count += 1;
                } else {
                    map.set(key, { tagType: t.tagType, tagValue: t.tagValue, count: 1 });
                }
            }
        }
        const list = Array.from(map.values());
        list.sort((a, b) => b.count - a.count);
        return list;
    }, [assets]);

    /** 按当前筛选类型过滤的标签 */
    const filteredTags = useMemo(() => {
        if (activeType === 'all') return aggregatedTags;
        return aggregatedTags.filter((t) => t.tagType === activeType);
    }, [aggregatedTags, activeType]);

    /** 按 tagType 分组（用于全部模式下的分区展示） */
    const groupedTags = useMemo(() => {
        const groups: Record<AssetTagType, AggregatedTag[]> = {
            person: [], scene: [], action: [], prop: [], emotion: [],
            brand: [], time: [], light: [], composition: [], style: [], custom: [],
        };
        for (const tag of filteredTags) {
            groups[tag.tagType]?.push(tag);
        }
        return groups;
    }, [filteredTags]);

    /** 按标签查看素材详情 */
    const handleViewTagAssets = useCallback(
        async (tag: AggregatedTag) => {
            setDetailTag(tag);
            setDetailVisible(true);
            setDetailLoading(true);
            try {
                const res = await listSmartAssets({ tags: [tag.tagValue], page: 1, pageSize: 100 });
                setDetailAssets(res.items ?? []);
            } catch (err) {
                message.error(`加载标签素材失败：${extractErr(err)}`);
            } finally {
                setDetailLoading(false);
            }
        },
        [message],
    );

    /** 提交批量打标签 */
    const handleBatchSubmit = useCallback(async () => {
        try {
            const values = await form.validateFields();
            const assetIds = (values.assetIds as string[]).filter(Boolean);
            if (assetIds.length === 0) {
                message.warning('请至少输入一个素材 ID');
                return;
            }
            const tags: BatchTagItem[] = (values.tags as BatchTagItem[]).filter(
                (t) => t.tagType && t.tagValue,
            );
            if (tags.length === 0) {
                message.warning('请至少添加一个标签');
                return;
            }
            setBatchSubmitting(true);
            const result = await batchTags({ assetIds, tags });
            message.success(
                `已为 ${assetIds.length} 个素材添加 ${result.tags?.length ?? tags.length} 个标签`,
            );
            setBatchVisible(false);
            form.resetFields();
            await fetchAssets();
        } catch (err) {
            if (err instanceof Error && err.message.includes('validate')) return;
            message.error(`批量打标签失败：${extractErr(err)}`);
        } finally {
            setBatchSubmitting(false);
        }
    }, [form, message, fetchAssets]);

    return (
        <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
            {/* ─── 钩子层：标题 + 维度筛选 + 批量打标签 ─── */}
            <TagsHeader
                activeType={activeType}
                onActiveTypeChange={setActiveType}
                onBatchClick={() => setBatchVisible(true)}
            />

            {/* ─── 展开层：标签云 ─── */}
            {loading ? (
                <div style={{ textAlign: 'center', padding: 80 }}>
                    <Spin size="large" />
                </div>
            ) : (
                <TagsCloud
                    activeType={activeType}
                    aggregatedTags={filteredTags}
                    groupedTags={groupedTags}
                    onTagClick={handleViewTagAssets}
                    onRefresh={fetchAssets}
                />
            )}

            {/* ─── 深化层：标签详情 Drawer ─── */}
            <TagDetailDrawer
                open={detailVisible}
                detailTag={detailTag}
                detailAssets={detailAssets}
                loading={detailLoading}
                onClose={() => {
                    setDetailVisible(false);
                    setDetailTag(null);
                    setDetailAssets([]);
                }}
            />

            {/* ─── 批量打标签 Modal ─── */}
            <TagsBatchModal
                open={batchVisible}
                form={form}
                submitting={batchSubmitting}
                onOk={handleBatchSubmit}
                onCancel={() => {
                    setBatchVisible(false);
                    form.resetFields();
                }}
            />
        </div>
    );
};

export default TagsPage;
