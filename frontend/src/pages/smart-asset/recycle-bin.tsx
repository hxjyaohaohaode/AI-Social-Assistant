/**
 * 智能素材库 — 回收站页
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层：顶部统计卡（待恢复项数 / 即将过期数） + 列表展示
 *   2. 展开层：列表项展示素材快照缩略图 + 删除时间 + 倒计时 + 操作按钮
 *   3. 深化层：恢复 + 彻底删除 + 批量清空（过期前二次确认）
 *   4. 浅色配色，无边框设计，玻璃质感容器，Spring 动效
 *
 * 后端接口：
 *   - GET /api/smart-assets/recycle-bin（列表）
 *   - POST /api/smart-assets/recycle-bin/:id/restore（恢复）
 *   - DELETE /api/smart-assets/recycle-bin/:id（彻底删除）
 *
 * 业务规则：
 *   - 默认 30 天有效期，到期自动彻底删除（后端定时任务清理）
 *   - 删除二次确认（防误删）
 *   - 支持单个恢复 / 彻底删除 / 批量清空
 *
 * 子组件：
 *   - RecycleStatsCards  顶部统计卡
 *   - RecycleItemCard    单个回收站项卡片
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Button, Row, Space, Spin, Typography } from 'antd';
import Icon from '@/components/Icon';
import EmptyState from '@/components/EmptyState';
import {
    listRecycleBin,
    restoreRecycleItem,
    permanentDeleteRecycleItem,
    type RecycleBinItem,
} from '@/services/smart-asset';
import { extractErr, calcRemainingDays } from './utils';
import RecycleStatsCards, { type RecycleStats } from './components/RecycleStatsCards';
import RecycleItemCard from './components/RecycleItemCard';

const { Title, Paragraph } = Typography;

const RecycleBinPage: React.FC = () => {
    const { message, modal } = App.useApp();
    const [items, setItems] = useState<RecycleBinItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState<string | null>(null);

    /** 拉取回收站列表 */
    const fetchItems = useCallback(async () => {
        setLoading(true);
        try {
            const res = await listRecycleBin(1, 100);
            setItems(res.items ?? []);
        } catch (err) {
            message.error(`加载回收站失败：${extractErr(err)}`);
        } finally {
            setLoading(false);
        }
    }, [message]);

    useEffect(() => {
        fetchItems();
    }, [fetchItems]);

    /** 恢复单个素材 */
    const handleRestore = useCallback(
        async (item: RecycleBinItem) => {
            setActionLoading(`restore-${item.id}`);
            try {
                await restoreRecycleItem(item.id);
                message.success('素材已恢复');
                await fetchItems();
            } catch (err) {
                message.error(`恢复失败：${extractErr(err)}`);
            } finally {
                setActionLoading(null);
            }
        },
        [fetchItems, message],
    );

    /** 彻底删除单个素材（二次确认） */
    const handlePermanentDelete = useCallback(
        (item: RecycleBinItem) => {
            modal.confirm({
                title: '彻底删除此素材？',
                content: '此操作不可撤销，素材将被永久删除。',
                okText: '彻底删除',
                cancelText: '取消',
                okButtonProps: { danger: true },
                onOk: async () => {
                    setActionLoading(`delete-${item.id}`);
                    try {
                        await permanentDeleteRecycleItem(item.id);
                        message.success('素材已彻底删除');
                        await fetchItems();
                    } catch (err) {
                        message.error(`删除失败：${extractErr(err)}`);
                    } finally {
                        setActionLoading(null);
                    }
                },
            });
        },
        [fetchItems, message, modal],
    );

    /** 批量清空回收站（全部已过期或全部内容） */
    const handleClearAll = useCallback(() => {
        if (items.length === 0) {
            message.info('回收站已为空');
            return;
        }
        modal.confirm({
            title: `清空回收站全部 ${items.length} 项？`,
            content: '此操作将永久删除所有回收站内容，不可撤销。',
            okText: '清空全部',
            cancelText: '取消',
            okButtonProps: { danger: true },
            onOk: async () => {
                setActionLoading('clear-all');
                try {
                    // 串行彻底删除，避免并发触发后端限流
                    for (const item of items) {
                        await permanentDeleteRecycleItem(item.id);
                    }
                    message.success(`已清空 ${items.length} 项回收站内容`);
                    await fetchItems();
                } catch (err) {
                    message.error(`清空失败：${extractErr(err)}`);
                    await fetchItems();
                } finally {
                    setActionLoading(null);
                }
            },
        });
    }, [items, fetchItems, message, modal]);

    /** 统计：即将过期（≤3 天）数量 */
    const stats = useMemo<RecycleStats>(() => {
        let expiringSoon = 0;
        let expired = 0;
        for (const item of items) {
            const days = calcRemainingDays(item.expireAt);
            if (days <= 0) expired += 1;
            else if (days <= 3) expiringSoon += 1;
        }
        return { total: items.length, expiringSoon, expired };
    }, [items]);

    return (
        <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
            {/* 钩子层：标题 + 操作 */}
            <div
                style={{
                    marginBottom: 24,
                    padding: '20px 24px',
                    background: 'rgba(250, 249, 247, 0.85)',
                    backdropFilter: 'blur(16px)',
                    borderRadius: 16,
                    boxShadow: '0 1px 3px rgba(26, 26, 30, 0.05)',
                }}
            >
                <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
                    <div>
                        <Title level={4} style={{ margin: 0 }}>
                            <Icon name="Trash" /> 回收站
                        </Title>
                        <Paragraph type="secondary" style={{ margin: '4px 0 0', fontSize: 12 }}>
                            已删除素材默认保留 30 天，期间可随时恢复；超期将自动彻底清理
                        </Paragraph>
                    </div>
                    <Space>
                        <Button
                            icon={React.createElement(Icon, { name: 'Refresh' })}
                            onClick={fetchItems}
                            loading={loading}
                        >
                            刷新
                        </Button>
                        <Button
                            danger
                            icon={React.createElement(Icon, { name: 'Trash' })}
                            onClick={handleClearAll}
                            loading={actionLoading === 'clear-all'}
                            disabled={items.length === 0}
                        >
                            清空全部
                        </Button>
                    </Space>
                </Space>
            </div>

            {/* 展开层：统计 + 列表 */}
            {!loading && items.length > 0 && <RecycleStatsCards stats={stats} />}

            {loading ? (
                <div style={{ textAlign: 'center', padding: 80 }}>
                    <Spin size="large" />
                </div>
            ) : items.length === 0 ? (
                <EmptyState
                    type="data"
                    description="回收站为空，删除的素材将在此处显示"
                    retryText="刷新"
                    onRetry={fetchItems}
                />
            ) : (
                <Row gutter={[20, 20]}>
                    {items.map((item, idx) => (
                        <RecycleItemCard
                            key={item.id}
                            item={item}
                            index={idx}
                            actionLoading={actionLoading}
                            onRestore={handleRestore}
                            onPermanentDelete={handlePermanentDelete}
                        />
                    ))}
                </Row>
            )}
        </div>
    );
};

export default RecycleBinPage;
