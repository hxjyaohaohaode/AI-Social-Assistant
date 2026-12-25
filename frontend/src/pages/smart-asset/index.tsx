/**
 * 智能素材库 — 素材市场主页（重构成编排型主页面）。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层（第一章 1.3 / 第八章 8.1）：顶部搜索栏 + 类型筛选 + 标签筛选 + 上传按钮（首屏可见）
 *   2. 展开层：Bento Grid 网格展示素材卡片（AssetCard 子组件渲染）
 *   3. 深化层：卡片悬浮显示操作按钮（详情/AI 识别/删除）
 *   4. 浅色配色（暖米白 #FAF9F7 + 燕麦白 #F5F3EF），无边框设计，透明容器
 *   5. Spring 物理动画，悬停浮起 + 阴影柔和
 *
 * 任务2 增强能力：
 *   - 每张卡片左上角悬浮 checkbox 选择入口
 *   - 批量工具栏：批量打标签 / 批量删除（回收站） / 批量加入聚类 / 批量导出
 *
 * 重构说明：
 *   - 数据加载与批量操作逻辑下沉到 useAssets 钩子
 *   - 顶部筛选栏抽离为 AssetFilterBar 组件
 *   - 单卡渲染抽离为 AssetCard 组件
 *   - 批量打标签 / 批量加入聚类 Modal 抽离为独立组件，并使用 React.lazy 懒加载
 *
 * 后端接口：见 hooks/useAssets.ts
 * 信息时效：截至 2026-07-19
 */
import React, { Suspense, useMemo } from 'react';
import { Button, Pagination, Row } from 'antd';
import { useNavigate } from 'react-router-dom';
import Icon from '@/components/Icon';
import EmptyState from '@/components/EmptyState';
import SkeletonCard from '@/components/SkeletonCard';
import BatchToolbar from '@/components/BatchToolbar';
import { useAssets } from './hooks/useAssets';
import AssetFilterBar from './components/AssetFilterBar';
import AssetCard from './components/AssetCard';

// Modal 类组件懒加载（非首屏，减少首屏 JS 体积）
const BatchTagModal = React.lazy(() => import('./components/BatchTagModal'));
const BatchClusterModal = React.lazy(() => import('./components/BatchClusterModal'));

const SmartAssetMarketPage: React.FC = () => {
    const navigate = useNavigate();
    const {
        data, loading, total, page, pageSize, setPage, fetchData,
        keyword, setKeyword, tagInput, setTagInput, activeTags, activeType,
        setActiveType, handleAddTag, handleRemoveTag,
        selectedIds, setSelectedIds, toggleSelect,
        batchTagOpen, setBatchTagOpen, batchTagValue, setBatchTagValue,
        batchTagType, setBatchTagType, batchTagSubmitting,
        openBatchTagModal, submitBatchTag,
        batchClusterOpen, setBatchClusterOpen, clusters, targetClusterId,
        setTargetClusterId, batchClusterSubmitting,
        openBatchClusterModal, submitBatchCluster,
        batchExportLoading, handleBatchExport, handleBatchDelete, handleDelete,
    } = useAssets();

    /** 空状态判断（仅在加载完成且无数据时展示） */
    const showEmpty = useMemo(() => !loading && data.length === 0, [loading, data.length]);

    /** 顶部输入框统一受控：keyword 与 tagInput 保持同步 */
    const handleKeywordChange = (val: string) => {
        setKeyword(val);
        setTagInput(val);
    };

    return (
        <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
            {/* ─── 钩子层：顶部搜索栏 ─── */}
            <AssetFilterBar
                keyword={keyword || tagInput}
                onKeywordChange={handleKeywordChange}
                onAddTag={handleAddTag}
                activeTags={activeTags}
                onRemoveTag={handleRemoveTag}
                activeType={activeType}
                onTypeChange={(val) => { setActiveType(val); setPage(1); }}
                onUploadClick={() => navigate('/smart-assets/upload')}
            />

            {/* ─── 展开层：素材网格 + 批量操作工具栏 ─── */}
            <BatchToolbar
                selectedCount={selectedIds.length}
                onCancel={() => setSelectedIds([])}
                actions={[
                    {
                        key: 'tag', label: '批量打标签',
                        icon: React.createElement(Icon, { name: 'Tag' }),
                        onClick: openBatchTagModal,
                    },
                    {
                        key: 'cluster', label: '加入聚类',
                        icon: React.createElement(Icon, { name: 'Folder' }),
                        onClick: openBatchClusterModal,
                    },
                    {
                        key: 'export', label: batchExportLoading ? '导出中...' : '导出 CSV',
                        icon: React.createElement(Icon, { name: 'Download' }),
                        onClick: handleBatchExport,
                        disabled: batchExportLoading,
                    },
                    {
                        key: 'delete', label: '批量删除',
                        icon: React.createElement(Icon, { name: 'Trash' }),
                        onClick: handleBatchDelete,
                        danger: true,
                    },
                ]}
            />

            {loading ? (
                <SkeletonCard type="card" count={8} />
            ) : showEmpty ? (
                <EmptyState
                    preset="no-data"
                    type="asset"
                    title="素材库为空"
                    description="素材库暂无素材，点击右上角「上传素材」开始添加"
                    retryText="刷新"
                    onRetry={fetchData}
                />
            ) : (
                <>
                    <Row gutter={[20, 20]}>
                        {data.map((asset, idx) => (
                            <AssetCard
                                key={asset.id}
                                asset={asset}
                                index={idx}
                                isSelected={selectedIds.includes(asset.id)}
                                onToggleSelect={toggleSelect}
                                onDelete={handleDelete}
                            />
                        ))}
                    </Row>

                    {/* 分页 */}
                    {total > pageSize && (
                        <div style={{ marginTop: 32, textAlign: 'center' }}>
                            <Pagination
                                current={page}
                                pageSize={pageSize}
                                total={total}
                                onChange={(p) => setPage(p)}
                                showSizeChanger={false}
                                showTotal={(t) => `共 ${t} 项`}
                            />
                        </div>
                    )}
                </>
            )}

            {/* 右下角悬浮快捷入口（语义化创作） — Spring 微动效 + 入场动画 */}
            <div
                style={{
                    position: 'fixed',
                    right: 32,
                    bottom: 48,
                    zIndex: 100,
                    animation: 'pageEnter 0.5s 200ms var(--spring-heavy) both',
                }}
            >
                <Button
                    type="primary"
                    shape="round"
                    size="large"
                    icon={React.createElement(Icon, { name: 'Sparkles' })}
                    onClick={() => navigate('/smart-assets/semantic-create')}
                    style={{
                        boxShadow: '0 8px 16px rgba(74, 111, 165, 0.24)',
                        transition: 'transform 0.25s var(--spring-medium), box-shadow 0.25s var(--spring-medium)',
                    }}
                    className="semantic-create-fab"
                >
                    语义化创作
                </Button>
            </div>

            {/* Modal 懒加载，Suspense 兜底 */}
            <Suspense fallback={null}>
                <BatchTagModal
                    open={batchTagOpen}
                    selectedCount={selectedIds.length}
                    value={batchTagValue}
                    onValueChange={setBatchTagValue}
                    tagType={batchTagType}
                    onTagTypeChange={setBatchTagType}
                    submitting={batchTagSubmitting}
                    onOk={submitBatchTag}
                    onCancel={() => setBatchTagOpen(false)}
                />
            </Suspense>

            <Suspense fallback={null}>
                <BatchClusterModal
                    open={batchClusterOpen}
                    selectedCount={selectedIds.length}
                    clusters={clusters}
                    targetClusterId={targetClusterId}
                    onTargetChange={setTargetClusterId}
                    submitting={batchClusterSubmitting}
                    onOk={submitBatchCluster}
                    onCancel={() => setBatchClusterOpen(false)}
                />
            </Suspense>
        </div>
    );
};

export default SmartAssetMarketPage;
