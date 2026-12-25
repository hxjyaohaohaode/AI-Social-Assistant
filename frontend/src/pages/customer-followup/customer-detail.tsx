import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
    App, Button, Typography, Space, Empty, Spin,
} from 'antd';
import Icon from '@/components/Icon';
import {
    getCustomer, getCommunicationHistory, addCommunicationRecord, trackConversion,
} from '@/services/customer-followup';
import type {
    Customer, CommunicationRecord,
    AddCommunicationParams, TrackConversionParams,
} from '@/types/customer-followup';
import CustomerInfoCard from './components/CustomerInfoCard';
import CommunicationTimeline from './components/CommunicationTimeline';
import AddCommunicationModal from './components/AddCommunicationModal';
import ConversionTrackingModal from './components/ConversionTrackingModal';
import { parseDetailLike, parsePageItems } from '@/utils/schema-guard';

const { Text } = Typography;

/**
 * 客户详情页：客户信息 + 沟通历史时间线 + 添加沟通 + 转化追踪
 *
 * 设计规范合规：
 * - 非对称构图：左栏客户信息 35%，右栏沟通历史 65%
 * - Lucide SVG 图标
 * - 子组件抽离至 ./components/，主文件聚焦状态与事件管理
 */
const CustomerDetailPage: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { message } = App.useApp();

    const [customer, setCustomer] = useState<Customer | null>(null);
    const [communications, setCommunications] = useState<CommunicationRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [addModalVisible, setAddModalVisible] = useState(false);
    const [conversionModalVisible, setConversionModalVisible] = useState(false);
    const [addForm, setAddForm] = useState<AddCommunicationParams>({
        channel: 'private_message',
        content: '',
        direction: 'outbound',
        aiGenerated: false,
    });
    const [conversionForm, setConversionForm] = useState<TrackConversionParams>({
        stage: 'contacted',
    });
    const [submitting, setSubmitting] = useState(false);

    const loadData = useCallback(async () => {
        if (!id) return;
        setLoading(true);
        try {
            const [custRes, commRes] = await Promise.all([
                getCustomer(id),
                getCommunicationHistory(id, 1, 100),
            ]);
            // M-03: 客户详情/沟通历史 schema 守卫，畸形数据进入稳定空态
            setCustomer(parseDetailLike<Customer>(custRes.data, 'followup/customers/:id'));
            setCommunications(parsePageItems<CommunicationRecord>(commRes.data, 'followup/customers/:id/communications').items);
        } catch {
            message.error('加载客户信息失败');
        } finally {
            setLoading(false);
        }
    }, [id, message]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const handleAddCommunication = async () => {
        if (!customer || !addForm.content.trim()) {
            message.warning('请输入沟通内容');
            return;
        }
        setSubmitting(true);
        try {
            await addCommunicationRecord(customer.id, addForm);
            message.success('沟通记录已添加');
            setAddModalVisible(false);
            setAddForm({
                channel: 'private_message',
                content: '',
                direction: 'outbound',
                aiGenerated: false,
            });
            await loadData();
        } catch {
            message.error('添加失败');
        } finally {
            setSubmitting(false);
        }
    };

    const handleTrackConversion = async () => {
        if (!customer) return;
        setSubmitting(true);
        try {
            await trackConversion(customer.id, conversionForm);
            message.success('转化阶段已更新');
            setConversionModalVisible(false);
            await loadData();
        } catch {
            message.error('更新失败');
        } finally {
            setSubmitting(false);
        }
    };

    if (loading) {
        return <div style={{ padding: 24, textAlign: 'center' }}><Spin /></div>;
    }

    if (!customer) {
        return (
            <div style={{ padding: 24 }}>
                <Empty description="客户不存在">
                    <Button onClick={() => navigate('/customer/followup')}>返回列表</Button>
                </Empty>
            </div>
        );
    }

    return (
        <div style={{ padding: 24, background: '#F7F8FA', minHeight: '100vh' }}>
            <div style={{ marginBottom: 16 }}>
                <Space>
                    <Button
                        type="text"
                        icon={<Icon name="ArrowLeft" size={14} />}
                        onClick={() => navigate('/customer/followup')}
                    />
                    <Text type="secondary">客户跟进</Text>
                    <Icon name="ChevronRight" size={12} color="#B5B4B0" />
                    <Text>{customer.name}</Text>
                </Space>
            </div>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                {/* 左栏：客户信息 */}
                <div style={{ flex: '1 1 30%', minWidth: 280 }}>
                    <CustomerInfoCard
                        customer={customer}
                        onAddCommunication={() => setAddModalVisible(true)}
                        onTrackConversion={() => setConversionModalVisible(true)}
                    />
                </div>

                {/* 右栏：沟通历史时间线 */}
                <div style={{ flex: '1 1 65%', minWidth: 400 }}>
                    <CommunicationTimeline
                        communications={communications}
                        onAddFirst={() => setAddModalVisible(true)}
                    />
                </div>
            </div>

            {/* 添加沟通记录 Modal */}
            <AddCommunicationModal
                open={addModalVisible}
                form={addForm}
                onFormChange={(patch) => setAddForm((prev) => ({ ...prev, ...patch }))}
                onOk={handleAddCommunication}
                onCancel={() => setAddModalVisible(false)}
                submitting={submitting}
            />

            {/* 转化追踪 Modal */}
            <ConversionTrackingModal
                open={conversionModalVisible}
                form={conversionForm}
                onFormChange={(patch) => setConversionForm((prev) => ({ ...prev, ...patch }))}
                onOk={handleTrackConversion}
                onCancel={() => setConversionModalVisible(false)}
                submitting={submitting}
            />
        </div>
    );
};

export default CustomerDetailPage;
