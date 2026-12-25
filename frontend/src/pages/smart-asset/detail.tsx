/**
 * 智能素材库 — 素材详情页
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层：大尺寸预览图 + 元数据卡片（DetailHeader / DetailPreviewColumn / DetailMetadataColumn）
 *   2. 展开层：标签列表（11 维分组）（DetailTagsSection）
 *   3. 深化层：编辑元数据 + 触发 AI 识别 + 软删除（DetailEditModal）
 *   4. 浅色配色，无边框设计，玻璃质感容器，错落布局
 *
 * 后端接口：
 *   - GET /api/smart-assets/:id（详情）
 *   - GET /api/smart-assets/:id/tags（标签列表）
 *   - PATCH /api/smart-assets/:id（更新元数据）
 *   - POST /api/smart-assets/:id/recognize（触发 AI 识别）
 *   - DELETE /api/smart-assets/:id（软删除）
 *   - GET /api/smart-assets/relations（关联关系，按 assetId 筛选）
 *
 * URL 参数：
 *   - :id 素材 ID（必填）
 *   - ?action=recognize 自动触发识别
 *
 * 信息时效：截至 2026-07-23
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Form, Row, Skeleton } from 'antd';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import EmptyState from '@/components/EmptyState';
import {
    getSmartAsset,
    getSmartAssetTags,
    updateSmartAsset,
    recognizeSmartAsset,
    softDeleteSmartAsset,
    listRelations,
    buildAssetUrl,
    type SmartAsset,
    type SmartAssetTag,
    type SmartAssetRelation,
} from '@/services/smart-asset';
import { extractErr } from './utils';
import { parseDetailLike, parseListLike } from '@/utils/schema-guard';
import DetailHeader from './components/DetailHeader';
import DetailPreviewColumn from './components/DetailPreviewColumn';
import DetailMetadataColumn from './components/DetailMetadataColumn';
import DetailTagsSection from './components/DetailTagsSection';
import DetailEditModal from './components/DetailEditModal';

const SmartAssetDetailPage: React.FC = () => {
    const { message, modal } = App.useApp();
    const navigate = useNavigate();
    const params = useParams<{ id: string }>();
    const [searchParams] = useSearchParams();
    const assetId = params.id;

    const [asset, setAsset] = useState<SmartAsset | null>(null);
    const [tags, setTags] = useState<SmartAssetTag[]>([]);
    const [relations, setRelations] = useState<SmartAssetRelation[]>([]);
    const [loading, setLoading] = useState(true);
    const [tagsLoading, setTagsLoading] = useState(false);
    const [recognizing, setRecognizing] = useState(false);
    const [editVisible, setEditVisible] = useState(false);
    const [editSubmitting, setEditSubmitting] = useState(false);
    const [form] = Form.useForm();

    /** 拉取素材详情 */
    const fetchDetail = useCallback(async () => {
        if (!assetId) {
            message.error('缺少素材 ID');
            navigate('/smart-assets');
            return;
        }
        setLoading(true);
        try {
            const data = await getSmartAsset(assetId);
            // M-03: 详情 schema 守卫（确认存在性，字段原样保留），异常进 EmptyState 稳定分支
            setAsset(parseDetailLike<SmartAsset>(data, 'smart-assets/:id'));
        } catch (err) {
            message.error(`加载素材失败：${extractErr(err)}`);
        } finally {
            setLoading(false);
        }
    }, [assetId, navigate, message]);

    /** 拉取标签 */
    const fetchTags = useCallback(async () => {
        if (!assetId) return;
        setTagsLoading(true);
        try {
            const data = await getSmartAssetTags(assetId);
            setTags(parseListLike<SmartAssetTag>(data, 'smart-assets/:id/tags'));
        } catch (err) {
            message.error(`加载标签失败：${extractErr(err)}`);
        } finally {
            setTagsLoading(false);
        }
    }, [assetId, message]);

    /** 拉取关联关系 */
    const fetchRelations = useCallback(async () => {
        if (!assetId) return;
        try {
            const data = await listRelations(assetId);
            setRelations(parseListLike<SmartAssetRelation>(data, 'smart-assets/relations'));
        } catch (err) {
            // 关联关系加载失败不阻断主流程
            console.warn('加载关联关系失败', err);
        }
    }, [assetId]);

    useEffect(() => {
        fetchDetail();
        fetchTags();
        fetchRelations();
    }, [fetchDetail, fetchTags, fetchRelations]);

    /** 触发 AI 识别 */
    const handleRecognize = useCallback(async () => {
        if (!assetId) return;
        setRecognizing(true);
        try {
            const result = await recognizeSmartAsset(assetId);
            if (result.error) {
                message.warning(`识别完成但有警告：${result.error}`);
            } else {
                message.success(
                    `识别完成，共生成 ${result.tags.length} 个标签（耗时 ${result.duration}ms）`,
                );
            }
            await fetchTags();
        } catch (err) {
            message.error(`识别失败：${extractErr(err)}`);
        } finally {
            setRecognizing(false);
        }
    }, [assetId, fetchTags, message]);

    /** 自动触发识别（URL 参数 ?action=recognize） */
    useEffect(() => {
        if (asset && searchParams.get('action') === 'recognize' && !recognizing) {
            handleRecognize();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asset]);

    /** 软删除（二次确认） */
    const handleDelete = useCallback(() => {
        if (!asset) return;
        modal.confirm({
            title: '确认删除此素材？',
            content: '素材将移入回收站，30 天内可恢复。',
            okText: '删除',
            cancelText: '取消',
            okButtonProps: { danger: true },
            onOk: async () => {
                try {
                    await softDeleteSmartAsset(asset.id);
                    message.success('素材已移入回收站');
                    navigate('/smart-assets');
                } catch (err) {
                    message.error(`删除失败：${extractErr(err)}`);
                }
            },
        });
    }, [asset, navigate, message, modal]);

    /** 打开编辑元数据 Modal（同步填充表单） */
    const handleEditOpen = useCallback(() => {
        if (!asset) return;
        form.setFieldsValue({
            metadata: JSON.stringify(asset.metadata ?? {}, null, 2),
        });
        setEditVisible(true);
    }, [asset, form]);

    /** 提交元数据编辑 */
    const handleEditSubmit = useCallback(async () => {
        if (!asset) return;
        try {
            const values = await form.validateFields();
            const metadataStr = (values.metadata as string)?.trim();
            let metadata: Record<string, unknown> | undefined;
            if (metadataStr) {
                try {
                    metadata = JSON.parse(metadataStr);
                } catch {
                    message.error('元数据必须是合法的 JSON 格式');
                    return;
                }
            }
            setEditSubmitting(true);
            const updated = await updateSmartAsset(asset.id, { metadata });
            setAsset(updated);
            message.success('元数据已更新');
            setEditVisible(false);
        } catch (err) {
            if (err instanceof Error && err.message.includes('validate')) return;
            message.error(`更新失败：${extractErr(err)}`);
        } finally {
            setEditSubmitting(false);
        }
    }, [asset, form, message]);

    /** 预览 URL */
    const previewUrl = useMemo(() => {
        if (!asset) return null;
        return buildAssetUrl(asset.thumbnailPath) || buildAssetUrl(asset.filePath);
    }, [asset]);

    if (loading) {
        return (
            <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
                <Skeleton active paragraph={{ rows: 8 }} />
            </div>
        );
    }

    if (!asset) {
        return (
            <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
                <EmptyState
                    type="error"
                    description="素材不存在或已被彻底删除"
                    retryText="返回素材市场"
                    onRetry={() => navigate('/smart-assets')}
                />
            </div>
        );
    }

    return (
        <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
            {/* 顶部导航条 */}
            <DetailHeader
                asset={asset}
                recognizing={recognizing}
                onRecognize={handleRecognize}
                onEdit={handleEditOpen}
                onDelete={handleDelete}
                onBack={() => navigate('/smart-assets')}
            />

            {/* 预览图 + 元数据（错落布局） */}
                    <Row gutter={[20, 20]}>
                          <DetailPreviewColumn previewUrl={previewUrl} assetId={asset.id} />
                    <DetailMetadataColumn asset={asset} relations={relations} />
                        </Row>
                          
            {/* 标签体系（11 维分组） */}
            <DetailTagsSection tags={tags} loading={tagsLoading} onRefresh={fetchTags} />

            {/* 编辑元数据 Modal */}
            <DetailEditModal
                open={editVisible}
                form={form}
                submitting={editSubmitting}
                onOk={handleEditSubmit}
                onCancel={() => setEditVisible(false)}
            />
        </div>
    );
};

export default SmartAssetDetailPage;
