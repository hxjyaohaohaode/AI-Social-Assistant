import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    App, Card, Row, Col, Button, Input, Select, Typography, Space,
    Statistic,
} from 'antd';
import Icon from '@/components/Icon';
import SkeletonCard from '@/components/SkeletonCard';
import EmptyState from '@/components/EmptyState';
import {
    listFollowupTasks, getFollowupStatistics,
} from '@/services/customer-followup';
import type {
    FollowupTask, FollowupStatistics, FollowupStatus, FollowupPriority,
} from '@/types/customer-followup';
import TaskCard from './components/TaskCard';
import CreateTaskForm from './components/CreateTaskForm';

const { Title, Text } = Typography;
const { Search } = Input;

const CustomerFollowupPage: React.FC = () => {
    const { message } = App.useApp();
    const navigate = useNavigate();

    const [tasks, setTasks] = useState<FollowupTask[]>([]);
    const [stats, setStats] = useState<FollowupStatistics | null>(null);
    const [loading, setLoading] = useState(false);
    const [statusFilter, setStatusFilter] = useState<FollowupStatus | undefined>(undefined);
    const [priorityFilter, setPriorityFilter] = useState<FollowupPriority | undefined>(undefined);
    const [keyword, setKeyword] = useState('');
    const [createVisible, setCreateVisible] = useState(false);

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [taskResult, statsResult] = await Promise.all([
                listFollowupTasks({
                    status: statusFilter,
                    priority: priorityFilter,
                    keyword,
                    page: 1,
                    pageSize: 50,
                }),
                getFollowupStatistics(),
            ]);
            setTasks(taskResult.data?.items ?? []);
            setStats(statsResult.data ?? null);
        } catch {
            message.error('加载跟进任务失败');
        } finally {
            setLoading(false);
        }
    }, [message, statusFilter, priorityFilter, keyword]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    return (
        <div style={{ padding: 24, background: '#F7F8FA', minHeight: '100vh' }}>
            <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                    <Title level={3} style={{ marginBottom: 4 }}>
                        <Icon name="BellRing" size={22} style={{ marginRight: 8 }} />
                        客户跟进中心
                    </Title>
                    <Text type="secondary">任务管理 · AI 话术生成 · 沟通记录 · 转化追踪</Text>
                </div>
                <Button type="primary" icon={<Icon name="Plus" size={14} />} onClick={() => setCreateVisible(true)}>
                    新建任务
                </Button>
            </div>

            {/* 统计卡片：Bento Grid 非对称布局 */}
            <Row gutter={[12, 12]} style={{ marginBottom: 20 }}>
                <Col xs={12} sm={6}>
                    <Card style={{ borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)' }}>
                        <Statistic title="总客户" value={stats?.total ?? 0} valueStyle={{ color: '#1A1A1E' }} />
                    </Card>
                </Col>
                <Col xs={12} sm={6}>
                    <Card style={{ borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)' }}>
                        <Statistic title="已联系" value={stats?.contacted ?? 0} valueStyle={{ color: '#4A6FA5' }} />
                    </Card>
                </Col>
                <Col xs={12} sm={6}>
                    <Card style={{ borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)' }}>
                        <Statistic title="已转化" value={stats?.converted ?? 0} valueStyle={{ color: '#3D7A6E' }} />
                    </Card>
                </Col>
                <Col xs={12} sm={6}>
                    <Card style={{ borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)' }}>
                        <Statistic
                            title="转化率"
                            value={stats?.conversionRate ?? 0}
                            suffix="%"
                            valueStyle={{ color: '#9B6DD1' }}
                        />
                    </Card>
                </Col>
            </Row>

            {/* 筛选栏 */}
            <Card style={{ marginBottom: 16, borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)' }}>
                <Space wrap>
                    <Search
                        placeholder="搜索任务标题或描述"
                        allowClear
                        onSearch={setKeyword}
                        style={{ width: 240 }}
                        prefix={<Icon name="Search" size={14} />}
                    />
                    <Select
                        placeholder="状态"
                        allowClear
                        value={statusFilter}
                        onChange={setStatusFilter}
                        style={{ width: 120 }}
                        options={[
                            { value: 'pending', label: '待处理' },
                            { value: 'in_progress', label: '进行中' },
                            { value: 'completed', label: '已完成' },
                            { value: 'cancelled', label: '已取消' },
                        ]}
                    />
                    <Select
                        placeholder="优先级"
                        allowClear
                        value={priorityFilter}
                        onChange={setPriorityFilter}
                        style={{ width: 100 }}
                        options={[
                            { value: 'low', label: '低' },
                            { value: 'medium', label: '中' },
                            { value: 'high', label: '高' },
                            { value: 'urgent', label: '紧急' },
                        ]}
                    />
                </Space>
            </Card>

            {/* 任务列表 */}
            <Card
                style={{ borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)' }}
                title={<Text strong>任务列表（{tasks.length}）</Text>}
            >
                {loading ? (
                    <SkeletonCard type="list" count={4} />
                ) : tasks.length === 0 ? (
                    <EmptyState
                        preset="no-data"
                        type="task"
                        title="暂无跟进任务"
                        description={keyword || statusFilter || priorityFilter
                            ? '当前筛选条件下没有匹配的跟进任务，可调整筛选条件'
                            : '尚未创建任何跟进任务，点击下方按钮开始跟进你的第一个客户'}
                    >
                        <Button type="primary" icon={<Icon name="Plus" size={14} />} onClick={() => setCreateVisible(true)}>
                            创建第一个任务
                        </Button>
                    </EmptyState>
                ) : (
                    <div>
                        {tasks.map((task) => (
                            <TaskCard
                                key={task.id}
                                task={task}
                                onClick={() => navigate(`/customer/followup/tasks/${task.id}`)}
                            />
                        ))}
                    </div>
                )}
            </Card>

            <CreateTaskForm
                visible={createVisible}
                onClose={() => setCreateVisible(false)}
                onSuccess={loadData}
            />
        </div>
    );
};

export default CustomerFollowupPage;
