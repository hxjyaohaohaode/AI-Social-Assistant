import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { App, Card, Button, Input, Spin, Typography, Space, Empty } from 'antd';
import Icon from '@/components/Icon';
import {
    getFollowupTask, updateFollowupTask, completeFollowupTask, generateTaskScript,
} from '@/services/customer-followup';
import type { FollowupTask, ScriptResult, UpdateFollowupTaskParams } from '@/types/customer-followup';
import TaskInfoCard from './components/TaskInfoCard';
import AiScriptPanel from './components/AiScriptPanel';

const { Text } = Typography;
const { TextArea } = Input;

/**
 * 任务详情页：展示任务信息 + AI 话术生成 + 状态流转
 *
 * 设计规范合规：
 * - 非对称构图：左栏任务信息 60%，右栏 AI 话术 40%
 * - Spring 物理动画：通过 CSS transition 模拟（cubic-bezier(0.34, 1.56, 0.64, 1)）
 * - Lucide SVG 图标
 *
 * 架构说明：
 * - 常量（statusOptions/priorityOptions/styleOptions）抽离到 constants.ts
 * - 任务信息卡片抽离到 components/TaskInfoCard.tsx
 * - AI 话术面板抽离到 components/AiScriptPanel.tsx
 * - 主文件聚焦：状态管理 + 事件处理 + 布局组合 + 实际话术卡片
 */
const TaskDetailPage: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { message, modal } = App.useApp();

    const [task, setTask] = useState<FollowupTask | null>(null);
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState(false);
    const [editForm, setEditForm] = useState<UpdateFollowupTaskParams>({});
    const [scriptResult, setScriptResult] = useState<ScriptResult | null>(null);
    const [scriptLoading, setScriptLoading] = useState(false);
    const [scriptStyle, setScriptStyle] = useState<string>('friendly');
    const [actualScript, setActualScript] = useState('');

    const loadTask = useCallback(async () => {
        if (!id) return;
        setLoading(true);
        try {
            const res = await getFollowupTask(id);
            setTask(res.data ?? null);
            setActualScript(res.data?.actualScript ?? '');
        } catch {
            message.error('加载任务失败');
        } finally {
            setLoading(false);
        }
    }, [id, message]);

    useEffect(() => {
        loadTask();
    }, [loadTask]);

    const handleSave = async () => {
        if (!task) return;
        try {
            await updateFollowupTask(task.id, editForm);
            message.success('已保存');
            setEditing(false);
            await loadTask();
        } catch {
            message.error('保存失败');
        }
    };

    const handleComplete = () => {
        if (!task) return;
        modal.confirm({
            title: '确认完成任务？',
            content: '任务完成后将无法继续编辑，但可查看历史记录。',
            okText: '确认完成',
            cancelText: '取消',
            onOk: async () => {
                try {
                    await completeFollowupTask(task.id, actualScript || undefined);
                    message.success('任务已完成');
                    await loadTask();
                } catch {
                    message.error('操作失败');
                }
            },
        });
    };

    const handleGenerateScript = async () => {
        if (!task) return;
        setScriptLoading(true);
        setScriptResult(null);
        try {
            const res = await generateTaskScript(task.id, {
                style: scriptStyle as 'professional' | 'friendly' | 'concise' | 'persuasive',
            });
            setScriptResult(res.data ?? null);
            message.success('话术已生成');
            await loadTask();
        } catch {
            message.error('话术生成失败');
        } finally {
            setScriptLoading(false);
        }
    };

    const handleSaveActualScript = async () => {
        if (!task || !actualScript.trim()) {
            message.warning('请输入实际使用的话术');
            return;
        }
        try {
            await updateFollowupTask(task.id, { actualScript });
            message.success('话术已记录');
            await loadTask();
        } catch {
            message.error('保存失败');
        }
    };

    const handleEdit = () => {
        if (!task) return;
        setEditForm({
            title: task.title,
            description: task.description ?? '',
            priority: task.priority,
            status: task.status,
            notes: task.notes ?? '',
        });
        setEditing(true);
    };

    if (loading) {
        return <div style={{ padding: 24, textAlign: 'center' }}><Spin /></div>;
    }

    if (!task) {
        return (
            <div style={{ padding: 24 }}>
                <Empty description="任务不存在">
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
                    <Text>任务详情</Text>
                </Space>
            </div>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                {/* 左栏：任务信息 + 实际使用话术 */}
                <div style={{ flex: '1 1 60%', minWidth: 400 }}>
                    <TaskInfoCard
                        task={task}
                        editing={editing}
                        editForm={editForm}
                        onEditFormChange={setEditForm}
                        onEdit={handleEdit}
                        onCancelEdit={() => setEditing(false)}
                        onSave={handleSave}
                        onComplete={handleComplete}
                        onNavigateCustomer={(customerId) => navigate(`/customer/followup/customers/${customerId}`)}
                    />

                    {/* 实际使用话术 */}
                    <Card
                        style={{ borderRadius: 12, border: 'none', boxShadow: '0 1px 3px rgba(26,26,30,0.04)' }}
                        title={<Space><Icon name="MessageSquare" size={14} /><span>实际使用话术</span></Space>}
                    >
                        <TextArea
                            rows={4}
                            value={actualScript}
                            onChange={(e) => setActualScript(e.target.value)}
                            placeholder="记录本次实际发送给客户的话术..."
                        />
                        <div style={{ marginTop: 8, textAlign: 'right' }}>
                            <Button
                                type="primary"
                                size="small"
                                icon={<Icon name="Save" size={12} />}
                                onClick={handleSaveActualScript}
                            >
                                保存话术
                            </Button>
                        </div>
                    </Card>
                </div>

                {/* 右栏：AI 话术生成 */}
                <div style={{ flex: '1 1 35%', minWidth: 320 }}>
                    <AiScriptPanel
                        scriptStyle={scriptStyle}
                        onScriptStyleChange={setScriptStyle}
                        scriptLoading={scriptLoading}
                        scriptResult={scriptResult}
                        task={task}
                        onGenerate={handleGenerateScript}
                        onUseAsActual={setActualScript}
                    />
                </div>
            </div>
        </div>
    );
};

export default TaskDetailPage;
