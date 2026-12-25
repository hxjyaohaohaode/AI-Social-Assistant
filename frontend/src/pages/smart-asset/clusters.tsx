/**
 * 智能素材库 — 聚类管理页
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层：按类型分组的聚类网格（IP 人物 / 场景组 / 风格组）
 *   2. 展开层：每个聚类卡片含封面/名称/素材数量/查看详情入口
 *   3. 深化层：聚类详情 Drawer 展示该聚类下所有素材
 *   4. 创建聚类：Modal 选择素材 + 命名 + 类型
 *   5. 浅色配色，错落布局，Spring 动效
 *
 * 后端接口：GET/POST /api/smart-assets/clusters + GET /（列表筛选）
 *
 * 子组件：
 *   - ClusterCard            单个聚类卡片
 *   - ClusterDetailDrawer    聚类详情抽屉
 *   - CreateClusterModal     创建聚类弹窗
 */
import React, { useEffect, useState, useCallback } from 'react';
import {
    App,
    Button,
    Form,
    Row,
    Segmented,
    Space,
    Spin,
    Typography,
} from 'antd';
import Icon from '@/components/Icon';
import EmptyState from '@/components/EmptyState';
import {
    listClusters,
    createCluster,
    listSmartAssets,
    type SmartAssetCluster,
    type ClusterType,
    type SmartAsset,
} from '@/services/smart-asset';
import { extractErr } from './utils';
import { parseListLike, parsePageItems, safeArray } from '@/utils/schema-guard';
import { CLUSTER_TYPE_OPTIONS } from './constants';
import ClusterCard from './components/ClusterCard';
import ClusterDetailDrawer from './components/ClusterDetailDrawer';
import CreateClusterModal from './components/CreateClusterModal';

const { Title, Paragraph } = Typography;

const ClustersPage: React.FC = () => {
    const { message } = App.useApp();
    const [clusters, setClusters] = useState<SmartAssetCluster[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeType, setActiveType] = useState<'all' | ClusterType>('all');
    const [createVisible, setCreateVisible] = useState(false);
    const [creating, setCreating] = useState(false);
    const [form] = Form.useForm();
    // 聚类详情 Drawer
    const [detailVisible, setDetailVisible] = useState(false);
    const [detailCluster, setDetailCluster] = useState<SmartAssetCluster | null>(null);
    const [detailAssets, setDetailAssets] = useState<SmartAsset[]>([]);
    const [detailLoading, setDetailLoading] = useState(false);

    /** 拉取聚类列表 */
    const fetchClusters = useCallback(async () => {
        setLoading(true);
        try {
            const result = await listClusters(activeType === 'all' ? undefined : activeType);
            // M-03: 聚类列表 schema 守卫（容器级，元素字段原样保留）
            setClusters(parseListLike<SmartAssetCluster>(result, 'smart-assets/clusters'));
        } catch (err) {
            message.error(`加载聚类失败：${extractErr(err)}`);
        } finally {
            setLoading(false);
        }
    }, [activeType, message]);

    useEffect(() => {
        fetchClusters();
    }, [fetchClusters]);

    /** 查看聚类详情：通过 clusterId 拉取素材列表 */
    const handleViewDetail = useCallback(
        async (cluster: SmartAssetCluster) => {
            setDetailCluster(cluster);
            setDetailVisible(true);
            setDetailLoading(true);
            try {
                const res = await listSmartAssets({ clusterId: cluster.id, pageSize: 100 });
                setDetailAssets(parsePageItems<SmartAsset>(res, 'smart-assets').items);
            } catch (err) {
                message.error(`加载聚类素材失败：${extractErr(err)}`);
            } finally {
                setDetailLoading(false);
            }
        },
        [message],
    );

    /** 提交创建聚类 */
    const handleCreate = useCallback(async () => {
        try {
            const values = await form.validateFields();
            const assetIds = (values.assetIds as string[]).filter(Boolean);
            if (assetIds.length === 0) {
                message.warning('请至少选择一个素材');
                return;
            }
            setCreating(true);
            await createCluster({
                clusterName: values.clusterName,
                clusterType: values.clusterType,
                description: values.description,
                assetIds,
            });
            message.success(`聚类「${values.clusterName}」创建成功`);
            setCreateVisible(false);
            form.resetFields();
            await fetchClusters();
        } catch (err) {
            if (err instanceof Error && err.message.includes('validate')) return;
            message.error(`创建失败：${extractErr(err)}`);
        } finally {
            setCreating(false);
        }
    }, [form, message, fetchClusters]);

    /** 关闭详情 Drawer 并清空状态 */
    const handleCloseDetail = () => {
        setDetailVisible(false);
        setDetailCluster(null);
        setDetailAssets([]);
    };

    /** 关闭创建聚类 Modal 并重置表单 */
    const handleCloseCreate = () => {
        setCreateVisible(false);
        form.resetFields();
    };

    return (
        <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
            {/* 钩子层：标题 + 类型筛选 + 创建按钮 */}
            <div
                style={{
                    marginBottom: 24,
                    padding: '20px 24px',
                    background: 'rgba(250, 249, 247, 0.85)',
                    backdropFilter: 'blur(16px)',
                    borderRadius: 16,
                    boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                }}
            >
                <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
                    <div>
                        <Title level={4} style={{ margin: 0 }}>
                            <Icon name="Layers" /> 聚类管理
                        </Title>
                        <Paragraph type="secondary" style={{ margin: '4px 0 0', fontSize: 12 }}>
                            按人物 IP / 场景 / 风格对素材分组，便于复用与检索
                        </Paragraph>
                    </div>
                    <Space>
                        <Segmented
                            value={activeType}
                            onChange={(val) => setActiveType(val as 'all' | ClusterType)}
                            options={CLUSTER_TYPE_OPTIONS}
                        />
                        <Button
                            type="primary"
                            icon={React.createElement(Icon, { name: 'Plus' })}
                            onClick={() => setCreateVisible(true)}
                        >
                            创建聚类
                        </Button>
                    </Space>
                </Space>
            </div>

            {/* 展开层：聚类网格 */}
            {loading ? (
                <div style={{ textAlign: 'center', padding: 80 }}>
                    <Spin size="large" />
                </div>
            ) : clusters.length === 0 ? (
                <EmptyState
                    type="data"
                    description="暂无聚类，点击「创建聚类」开始组织你的素材"
                    retryText="刷新"
                    onRetry={fetchClusters}
                />
            ) : (
                <Row gutter={[20, 20]}>
                    {clusters.map((c, idx) => (
                        <ClusterCard
                            key={c.id}
                            cluster={c}
                            index={idx}
                            onViewDetail={handleViewDetail}
                        />
                    ))}
                </Row>
            )}

            <ClusterDetailDrawer
                open={detailVisible}
                cluster={detailCluster}
                assets={detailAssets}
                loading={detailLoading}
                onClose={handleCloseDetail}
            />

            <CreateClusterModal
                open={createVisible}
                form={form}
                submitting={creating}
                onOk={handleCreate}
                onCancel={handleCloseCreate}
            />
        </div>
    );
};

export default ClustersPage;
